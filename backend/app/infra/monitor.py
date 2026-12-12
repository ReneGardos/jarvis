"""ResourceMonitor + HealthMonitor: what the machine has right now, and which local tools are installed.

Pure where possible: `snapshot()` reads the OS with the standard library (psutil only if present), and
`fits()` / `pick_profile()` are plain functions on that snapshot so hardware-aware decisions are testable.
Default target: Mac M1 with 16 GB RAM (docs/MEDIA_ENGINE.md).
"""
from __future__ import annotations

import os
import platform
import shutil
import time
from dataclasses import asdict, dataclass

GB = 1024 ** 3


@dataclass
class Snapshot:
    os: str
    arch: str
    cpu_count: int
    load_1m: float
    mem_total_gb: float
    mem_available_gb: float
    disk_free_gb: float
    metal: bool                 # Apple Silicon GPU via Metal (macOS arm64)
    tools: dict                 # name → path or ""
    at: float

    def as_dict(self) -> dict:
        d = asdict(self)
        d["cpu_percent"] = round(min(100.0, 100.0 * self.load_1m / max(1, self.cpu_count)), 1)
        d["mem_used_percent"] = round(100.0 * (1 - self.mem_available_gb / self.mem_total_gb), 1) if self.mem_total_gb else None
        return d


TOOLS = ("ffmpeg", "ffprobe", "adb", "ollama", "piper", "docker", "chromium", "google-chrome")


def _mem() -> tuple[float, float]:
    try:
        import psutil  # optional
        vm = psutil.virtual_memory()
        return vm.total / GB, vm.available / GB
    except Exception:  # noqa: BLE001
        pass
    try:                                   # Linux
        info = {}
        with open("/proc/meminfo") as f:
            for line in f:
                k, v = line.split(":", 1)
                info[k] = int(v.strip().split()[0]) * 1024
        return info["MemTotal"] / GB, info.get("MemAvailable", info["MemFree"]) / GB
    except Exception:  # noqa: BLE001
        pass
    try:                                   # macOS without psutil
        total = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
        return total / GB, total / GB * 0.5    # unknown free → assume half, conservative
    except Exception:  # noqa: BLE001
        return 0.0, 0.0


def snapshot(path: str = "/") -> Snapshot:
    total, avail = _mem()
    try:
        load = os.getloadavg()[0]
    except OSError:
        load = 0.0
    try:
        free = shutil.disk_usage(path).free / GB
    except OSError:
        free = 0.0
    system, arch = platform.system().lower(), platform.machine().lower()
    return Snapshot(os=system, arch=arch, cpu_count=os.cpu_count() or 1, load_1m=round(load, 2), mem_total_gb=round(total, 2),
                    mem_available_gb=round(avail, 2), disk_free_gb=round(free, 1), metal=system == "darwin" and arch in ("arm64", "aarch64"),
                    tools={t: shutil.which(t) or "" for t in TOOLS}, at=time.time())


# ------------------------------------------------------------------ hardware-aware decisions (pure)
@dataclass(frozen=True)
class Need:
    name: str
    mem_gb: float
    disk_gb: float = 0.5
    needs_gpu: bool = False
    max_load_per_cpu: float = 1.5


def fits(snap: Snapshot | dict, need: Need, *, reserve_gb: float = 2.0) -> tuple[bool, str]:
    """Can this job run now without starving the Mac? Keeps `reserve_gb` RAM free for macOS and the backend."""
    s = snap if isinstance(snap, dict) else snap.as_dict()
    if s["mem_available_gb"] - reserve_gb < need.mem_gb:
        return False, f"{need.name} needs ~{need.mem_gb:.1f} GB RAM, {max(0.0, s['mem_available_gb'] - reserve_gb):.1f} GB is free"
    if s["disk_free_gb"] < need.disk_gb:
        return False, f"{need.name} needs {need.disk_gb:.1f} GB disk, {s['disk_free_gb']:.1f} GB free"
    if need.needs_gpu and not s["metal"]:
        return False, f"{need.name} needs a GPU (Metal on Apple Silicon); none found"
    if s["load_1m"] / max(1, s["cpu_count"]) > need.max_load_per_cpu:
        return False, "The machine is busy right now (high CPU load) – try again shortly"
    return True, ""


# Render profiles: picked from free RAM so a 16 GB M1 never swaps itself to death.
PROFILES = (
    {"name": "1080p", "max_side": 1920, "min_free_gb": 6.0, "preset": "medium", "crf": 21},
    {"name": "720p", "max_side": 1280, "min_free_gb": 3.0, "preset": "veryfast", "crf": 23},
    {"name": "preview", "max_side": 640, "min_free_gb": 0.0, "preset": "veryfast", "crf": 28},
)


def pick_profile(snap: Snapshot | dict, wanted: str = "1080p") -> dict:
    s = snap if isinstance(snap, dict) else snap.as_dict()
    order = [p["name"] for p in PROFILES]
    start = order.index(wanted) if wanted in order else 0
    for p in PROFILES[start:]:
        if s["mem_available_gb"] >= p["min_free_gb"]:
            return dict(p)
    return dict(PROFILES[-1])


# Ollama model sizes (q4, approx. RAM while loaded). Used to refuse models that do not fit.
MODEL_RAM_GB = {"0.5b": 0.8, "1b": 1.2, "1.5b": 1.6, "3b": 2.8, "4b": 3.5, "7b": 5.5, "8b": 6.0, "12b": 9.0, "14b": 10.5, "32b": 22.0, "70b": 45.0}


def model_ram_gb(model: str) -> float | None:
    import re
    m = re.search(r"(\d+(?:\.\d+)?)b\b", (model or "").lower())
    return MODEL_RAM_GB.get(m.group(1) + "b") if m else None


def model_fits(snap: Snapshot | dict, model: str, reserve_gb: float = 2.5) -> tuple[bool, str]:
    need = model_ram_gb(model)
    if need is None:
        return True, ""                      # unknown size → let Ollama decide
    return fits(snap, Need(model, need, disk_gb=0, max_load_per_cpu=99), reserve_gb=reserve_gb)

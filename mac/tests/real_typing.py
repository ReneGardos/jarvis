"""Rigtig prøve på Windows, Mac og Linux: et vindue med et tekstfelt og en knap styres med Jarvis' egen mus og tastatur."""
import os
import platform
import threading
import time
import tkinter as tk

from jarvis_mac.desk import desk

d = desk()
MAC = platform.system() == "Darwin"
root = tk.Tk()
root.geometry("600x300+100+100")
root.attributes("-topmost", True)
box = tk.Entry(root, font=("Arial", 20))
box.place(x=20, y=20, width=500, height=50)
hits = []
btn = tk.Button(root, text="Tryk", command=lambda: hits.append(1))
btn.place(x=20, y=120, width=200, height=80)
dbl = []
pad = tk.Label(root, text="Dobbelt", bg="orange")
pad.place(x=260, y=120, width=200, height=80)
pad.bind("<Double-Button-1>", lambda e: dbl.append(1))
out = {}


def go():
    time.sleep(1.5)
    if platform.system() == "Windows":      # en ny Windows 11 åbner selv Start-menuen hen over vinduet
        d.key("esc")
        time.sleep(1)
        root.after(0, root.focus_force)
        time.sleep(0.5)
    at = lambda w: (w.winfo_rootx() + w.winfo_width() // 2, w.winfo_rooty() + w.winfo_height() // 2)  # noqa: E731
    d.click(*at(box))
    time.sleep(0.4)
    d.text("Hej æøå € fra Jarvis")
    time.sleep(0.6)
    d.click(*at(btn))
    time.sleep(0.6)
    out["text"] = box.get()
    for _ in range(2):       # to hurtige tryk fra en telefon skal blive til et dobbeltklik
        d.click(*at(pad))
        time.sleep(0.12)
    time.sleep(0.5)
    d.click(*at(box))
    time.sleep(0.6)
    d.key("end")
    d.key("backspace")
    time.sleep(0.5)
    out["efter"] = box.get()
    jpg = d.grab(1000, 60)[0]
    out["jpg"] = len(jpg)
    open("skaerm.jpg", "wb").write(jpg)
    if os.environ.get("CI"):
        import base64
        print("B64 skaerm", base64.b64encode(jpg).decode())
    out["vinduer"] = [] if MAC else d.windows()[:8]
    root.after(0, root.destroy)


threading.Thread(target=go, daemon=True).start()
root.after(20000, root.destroy)
root.mainloop()
print(out, hits, dbl, d.size())
assert out["text"] == "Hej æøå € fra Jarvis" and hits == [1] and dbl and out["efter"] == "Hej æøå € fra Jarvi" and out["jpg"] > 1500

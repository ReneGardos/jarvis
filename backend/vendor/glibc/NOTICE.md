# Jarvis' egen glibc (kun til Obscura)

Obscura (serverbrowseren, `app/tools/obscura.py`) kræver glibc 2.35, men Vercels servere har 2.34. Kan Obscura ikke starte
direkte, startes den gennem disse filer:

    ld-linux-x86-64.so.2 --library-path backend/vendor/glibc <obscura> …

Filerne er uændrede kopier fra Ubuntu 24.04 (x86-64):

| Fil | Pakke | Version | Licens |
|---|---|---|---|
| ld-linux-x86-64.so.2, libc.so.6, libm.so.6 | libc6 | 2.39-0ubuntu8.12 | LGPL-2.1+ (GNU C Library) |
| libgcc_s.so.1 | libgcc-s1 | 14.2.0-4ubuntu2~24.04.1 | GPL-3.0 med GCC Runtime Library Exception |

Kildekode: https://launchpad.net/ubuntu/+source/glibc og https://launchpad.net/ubuntu/+source/gcc-14
Resten af Jarvis bruger dem ikke.

"""slow_start.py — Say when a delegate is about to inherit a low priority on Windows.

codex.py, claude_agent.py and agy.py call warn() before they start a run. A Windows scheduled task
starts its programs below normal priority, and everything they start inherits it: on a processor with
fast and slow cores the work then crawls while most of the processor is idle. It only warns, because a
low priority can be deliberate.
"""

from __future__ import annotations

import sys

LOW = {0x4000: "below normal", 0x40: "idle"}


def priority_class() -> int:
    """This process's Windows priority class, or 0 where it can't be read."""
    if sys.platform != "win32":
        return 0
    try:
        import ctypes

        kernel = ctypes.WinDLL("kernel32")
        kernel.GetCurrentProcess.restype = ctypes.c_void_p
        kernel.GetPriorityClass.argtypes = [ctypes.c_void_p]
        return kernel.GetPriorityClass(kernel.GetCurrentProcess())
    except (OSError, AttributeError):
        return 0


def warn(tag: str) -> None:
    name = LOW.get(priority_class())
    if name:
        sys.stderr.write(f"{tag} warning: this runs at {name} priority and the delegate inherits it, so it may "
                         "crawl. This run goes on. Before the next one, in the PowerShell that starts it: "
                         "(Get-Process -Id $PID).PriorityClass = 'Normal'\n")

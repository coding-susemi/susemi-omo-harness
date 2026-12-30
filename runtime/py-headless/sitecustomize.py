"""Auto-inject CREATE_NO_WINDOW for agent-spawned Python subprocesses on Windows.
Active ONLY when OMO_HEADLESS_SUBPROCESS=1 (never affects owner's interactive Python).
Respects explicit CREATE_NEW_CONSOLE / DETACHED_PROCESS / OMO_ALLOW_CONSOLE_WINDOW=1.
"""
import os
import sys

if (
    sys.platform == "win32"
    and os.environ.get("OMO_HEADLESS_SUBPROCESS") == "1"
    and os.environ.get("OMO_ALLOW_CONSOLE_WINDOW") != "1"
):
    try:
        import subprocess

        _NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
        _NEW_CONSOLE = getattr(subprocess, "CREATE_NEW_CONSOLE", 0x00000010)
        _DETACHED = getattr(subprocess, "DETACHED_PROCESS", 0x00000008)
        _CF_POS_IDX = 13
        _orig_init = subprocess.Popen.__init__

        if not getattr(_orig_init, "_omo_headless_patched", False):
            def _patched_popen_init(self, *args, **kwargs):
                if len(args) > _CF_POS_IDX:
                    cf = args[_CF_POS_IDX]
                    if not (cf & (_NEW_CONSOLE | _DETACHED)):
                        args = list(args)
                        args[_CF_POS_IDX] = cf | _NO_WINDOW
                        args = tuple(args)
                else:
                    cf = kwargs.get("creationflags", 0)
                    if not (cf & (_NEW_CONSOLE | _DETACHED)):
                        kwargs["creationflags"] = cf | _NO_WINDOW
                return _orig_init(self, *args, **kwargs)

            _patched_popen_init._omo_headless_patched = True
            subprocess.Popen.__init__ = _patched_popen_init
    except Exception:
        pass

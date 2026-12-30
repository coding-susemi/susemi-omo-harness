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
            def _inherit_fd(fd):
                try:
                    os.fstat(fd)
                    return fd
                except OSError:
                    return subprocess.DEVNULL

            def _patched_popen_init(self, *args, **kwargs):
                injected = False
                if len(args) > _CF_POS_IDX:
                    cf = args[_CF_POS_IDX]
                    if not (cf & (_NEW_CONSOLE | _DETACHED)):
                        args = list(args)
                        args[_CF_POS_IDX] = cf | _NO_WINDOW
                        args = tuple(args)
                        injected = True
                else:
                    cf = kwargs.get("creationflags", 0)
                    if not (cf & (_NEW_CONSOLE | _DETACHED)):
                        kwargs["creationflags"] = cf | _NO_WINDOW
                        injected = True
                if injected:
                    stdin_v = args[3] if len(args) > 3 else kwargs.get("stdin")
                    stdout_v = args[4] if len(args) > 4 else kwargs.get("stdout")
                    stderr_v = args[5] if len(args) > 5 else kwargs.get("stderr")
                    if stdin_v is None and stdout_v is None and stderr_v is None:
                        if len(args) > 3:
                            args = list(args)
                            if len(args) > 3:
                                args[3] = _inherit_fd(0)
                            if len(args) > 4:
                                args[4] = _inherit_fd(1)
                            else:
                                kwargs["stdout"] = _inherit_fd(1)
                            if len(args) > 5:
                                args[5] = _inherit_fd(2)
                            else:
                                kwargs["stderr"] = _inherit_fd(2)
                            args = tuple(args)
                        else:
                            kwargs["stdin"] = _inherit_fd(0)
                            kwargs["stdout"] = _inherit_fd(1)
                            kwargs["stderr"] = _inherit_fd(2)
                return _orig_init(self, *args, **kwargs)

            _patched_popen_init._omo_headless_patched = True
            subprocess.Popen.__init__ = _patched_popen_init
    except Exception:
        pass

# Headless Subprocess Default on Windows (Zero Console Window Popups)

Agent-spawned CLI/test/render subprocesses on Windows MUST run headlessly (`CREATE_NO_WINDOW` / `windowsHide: true`) so they NEVER pop visible `WindowsTerminal.exe` / `cmd.exe` / `conhost.exe` windows over the owner's desktop or steal focus.

## Why Windows 11 Pops Visible Terminals
When a background/detached parent (Node `eval`, Doriterm `hc`, `wscript.exe`) has no visible console and a child (especially `python.exe` running `pytest`, `blender.exe -b`, `taskkill.exe`, or `node.exe`) spawns a grandchild console executable **without** `CREATE_NO_WINDOW` (`0x08000000`), Windows 11 allocates a brand-new console through the default terminal host (`WindowsTerminal.exe -Embedding`) and pops a visible window on every single subprocess call.

## Mandatory Rules

1. **Python (`subprocess.run`, `subprocess.Popen`) on Windows (`sys.platform == "win32"`):**
   - Always pass `creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)` unless the owner explicitly requested a visible interactive terminal window.
   - Never pass `CREATE_NEW_CONSOLE` for background tests, Blender `-b`, Godot `--headless`, `pytest`, or helper scripts.
   - Example helper:
     ```python
     NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0) if sys.platform == "win32" else 0
     subprocess.run(cmd, capture_output=True, text=True, creationflags=NO_WINDOW)
     ```
2. **Node.js / Bun (`child_process.spawn`, `execFile`, `execFileSync`):**
   - Always pass `windowsHide: true`.
3. **PowerShell / Windows Scheduled Tasks:**
   - Background scheduled tasks must launch via hidden wrapper (`wscript.exe "<USER_HOME>\.local\bin\run-ps1-hidden.vbs" ...`) or `conhost.exe --headless`, never bare `powershell.exe` / `cmd.exe`.
4. **Exception:** Only when the owner explicitly asks to open a visible window on their desktop.

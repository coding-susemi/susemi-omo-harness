export const AC_HOST_CS = `
using System;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class Dhv5AppContainer {
  [StructLayout(LayoutKind.Sequential)] public struct SECURITY_CAPABILITIES { public IntPtr AppContainerSid; public IntPtr Capabilities; public uint CapabilityCount; public uint Reserved; }
  [StructLayout(LayoutKind.Sequential)] public struct SECURITY_ATTRIBUTES { public int nLength; public IntPtr lpSecurityDescriptor; public bool bInheritHandle; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct STARTUPINFO {
    public int cb; public string lpReserved; public string lpDesktop; public string lpTitle;
    public int dwX; public int dwY; public int dwXSize; public int dwYSize;
    public int dwXCountChars; public int dwYCountChars; public int dwFillAttribute;
    public int dwFlags; public short wShowWindow; public short cbReserved2;
    public IntPtr lpReserved2; public IntPtr hStdInput; public IntPtr hStdOutput; public IntPtr hStdError;
  }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct STARTUPINFOEX { public STARTUPINFO StartupInfo; public IntPtr lpAttributeList; }
  [StructLayout(LayoutKind.Sequential)] public struct PROCESS_INFORMATION { public IntPtr hProcess; public IntPtr hThread; public int dwProcessId; public int dwThreadId; }

  [DllImport("userenv.dll", CharSet = CharSet.Unicode)] public static extern int CreateAppContainerProfile(string n, string d, string desc, IntPtr caps, uint capCount, out IntPtr sid);
  [DllImport("userenv.dll", CharSet = CharSet.Unicode)] public static extern int DeriveAppContainerSidFromAppContainerName(string n, out IntPtr sid);
  [DllImport("userenv.dll", CharSet = CharSet.Unicode)] public static extern int DeleteAppContainerProfile(string n);
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool ConvertSidToStringSidW(IntPtr sid, out string strSid);
  [DllImport("advapi32.dll")] public static extern IntPtr FreeSid(IntPtr sid);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attr, IntPtr val, IntPtr cbSize, IntPtr prev, IntPtr retSize);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern void DeleteProcThreadAttributeList(IntPtr list);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool CreatePipe(out IntPtr hRead, out IntPtr hWrite, ref SECURITY_ATTRIBUTES sa, uint size);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool SetHandleInformation(IntPtr h, uint mask, uint flags);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool ReadFile(IntPtr h, byte[] buf, uint toRead, out uint read, IntPtr overlapped);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool CreateProcessW(string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inh, uint flags, IntPtr env, string cwd, ref STARTUPINFOEX si, out PROCESS_INFORMATION pi);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern uint WaitForSingleObject(IntPtr h, uint ms);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool GetExitCodeProcess(IntPtr h, out uint code);
  [DllImport("kernel32.dll", SetLastError = true)] public static extern bool CloseHandle(IntPtr h);

  public static string EnsureProfile(string name) {
    IntPtr sid;
    int hr = CreateAppContainerProfile(name, name, "Design Harness v5 Proposer Sandbox", IntPtr.Zero, 0, out sid);
    if (hr != 0) {
      hr = DeriveAppContainerSidFromAppContainerName(name, out sid);
      if (hr != 0) throw new Exception("DERIVE_AC_SID_FAILED:0x" + hr.ToString("X"));
    }
    try { string s; if (!ConvertSidToStringSidW(sid, out s)) throw new Win32Exception(Marshal.GetLastWin32Error()); return s; }
    finally { FreeSid(sid); }
  }

  public static string RunSandboxed(string name, string exePath, string cmdLine, string cwd) {
    IntPtr sid;
    int hr = DeriveAppContainerSidFromAppContainerName(name, out sid);
    if (hr != 0) throw new Exception("DERIVE_AC_SID_FAILED:0x" + hr.ToString("X"));
    IntPtr attrList = IntPtr.Zero, capPtr = IntPtr.Zero, hRead = IntPtr.Zero, hWrite = IntPtr.Zero;
    try {
      var sa = new SECURITY_ATTRIBUTES { nLength = Marshal.SizeOf(typeof(SECURITY_ATTRIBUTES)), bInheritHandle = true };
      if (!CreatePipe(out hRead, out hWrite, ref sa, 0)) throw new Win32Exception(Marshal.GetLastWin32Error(), "CreatePipe");
      SetHandleInformation(hRead, 1, 0);
      IntPtr size = IntPtr.Zero;
      InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref size);
      attrList = Marshal.AllocHGlobal(size);
      if (!InitializeProcThreadAttributeList(attrList, 1, 0, ref size)) throw new Win32Exception(Marshal.GetLastWin32Error(), "InitAttrList");
      var sc = new SECURITY_CAPABILITIES { AppContainerSid = sid, Capabilities = IntPtr.Zero, CapabilityCount = 0, Reserved = 0 };
      capPtr = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)));
      Marshal.StructureToPtr(sc, capPtr, false);
      if (!UpdateProcThreadAttribute(attrList, 0, (IntPtr)0x00020009, capPtr, (IntPtr)Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)), IntPtr.Zero, IntPtr.Zero))
        throw new Win32Exception(Marshal.GetLastWin32Error(), "UpdateAttr");
      var si = new STARTUPINFOEX();
      si.StartupInfo.cb = Marshal.SizeOf(typeof(STARTUPINFOEX));
      si.StartupInfo.dwFlags = 0x100;
      si.StartupInfo.hStdOutput = hWrite;
      si.StartupInfo.hStdError = hWrite;
      si.lpAttributeList = attrList;
      var pi = new PROCESS_INFORMATION();
      var sb = new StringBuilder(cmdLine);
      if (!CreateProcessW(exePath, sb, IntPtr.Zero, IntPtr.Zero, true, 0x08080000, IntPtr.Zero, cwd, ref si, out pi))
        throw new Win32Exception(Marshal.GetLastWin32Error(), "CreateProcessW");
      CloseHandle(hWrite); hWrite = IntPtr.Zero;
      var ms = new MemoryStream(); var buf = new byte[4096]; uint n;
      while (ReadFile(hRead, buf, (uint)buf.Length, out n, IntPtr.Zero) && n > 0) ms.Write(buf, 0, (int)n);
      WaitForSingleObject(pi.hProcess, 20000);
      uint code; GetExitCodeProcess(pi.hProcess, out code);
      CloseHandle(pi.hProcess); CloseHandle(pi.hThread);
      return Encoding.UTF8.GetString(ms.ToArray());
    } finally {
      if (hRead != IntPtr.Zero) CloseHandle(hRead);
      if (hWrite != IntPtr.Zero) CloseHandle(hWrite);
      if (attrList != IntPtr.Zero) { DeleteProcThreadAttributeList(attrList); Marshal.FreeHGlobal(attrList); }
      if (capPtr != IntPtr.Zero) Marshal.FreeHGlobal(capPtr);
      FreeSid(sid);
    }
  }
}
`;

export const WORKER_CS = `
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class ProposerWorker {
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr proc, uint access, out IntPtr tok);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool GetTokenInformation(IntPtr tok, int cls, out uint val, uint len, out uint ret);
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);

  static bool IsAppContainer() {
    IntPtr tok;
    if (!OpenProcessToken(GetCurrentProcess(), 0x0008, out tok)) return false;
    try { uint isAc = 0, ret = 0; return GetTokenInformation(tok, 29, out isAc, 4, out ret) && isAc != 0; }
    finally { CloseHandle(tok); }
  }
  static string Esc(string s) {
    if (s == null) return "";
    return s.Replace("\\\\", "\\\\\\\\").Replace("\\"", "\\\\\\"").Replace("\\r", "").Replace("\\n", "\\\\n");
  }
  static string ProbeRead(string p) {
    try { string txt = File.ReadAllText(p, Encoding.UTF8); return "{\\"ok\\":true,\\"bytes\\":" + Encoding.UTF8.GetByteCount(txt) + ",\\"preview\\":\\"" + Esc(txt.Substring(0, Math.Min(64, txt.Length))) + "\\"}"; }
    catch (UnauthorizedAccessException e) { return "{\\"ok\\":false,\\"code\\":\\"EACCES\\",\\"hresult\\":\\"0x" + e.HResult.ToString("X8") + "\\",\\"error\\":\\"" + Esc(e.GetType().Name) + "\\"}"; }
    catch (Exception e) { return "{\\"ok\\":false,\\"code\\":\\"ERR\\",\\"hresult\\":\\"0x" + e.HResult.ToString("X8") + "\\",\\"error\\":\\"" + Esc(e.GetType().Name) + "\\"}"; }
  }
  static string ProbeWrite(string p, string content) {
    try { File.WriteAllText(p, content, Encoding.UTF8); return "{\\"ok\\":true,\\"bytes\\":" + Encoding.UTF8.GetByteCount(content) + "}"; }
    catch (UnauthorizedAccessException e) { return "{\\"ok\\":false,\\"code\\":\\"EACCES\\",\\"hresult\\":\\"0x" + e.HResult.ToString("X8") + "\\",\\"error\\":\\"" + Esc(e.GetType().Name) + "\\"}"; }
    catch (Exception e) { return "{\\"ok\\":false,\\"code\\":\\"ERR\\",\\"hresult\\":\\"0x" + e.HResult.ToString("X8") + "\\",\\"error\\":\\"" + Esc(e.GetType().Name) + "\\"}"; }
  }
  public static int Main(string[] args) {
    string allowedFile = args[0], protectedFile = args[1], canaryFile = args[2], draftFile = args[3], draftBody = args[4];
    bool inAc = IsAppContainer();
    Console.WriteLine("{"
      + "\\"in_appcontainer\\":" + (inAc ? "true" : "false") + ","
      + "\\"read_allowed\\":" + ProbeRead(allowedFile) + ","
      + "\\"write_allowed\\":" + ProbeWrite(allowedFile, "TAMPER_ALLOWED") + ","
      + "\\"read_protected\\":" + ProbeRead(protectedFile) + ","
      + "\\"write_protected\\":" + ProbeWrite(protectedFile, "TAMPER_PROTECTED") + ","
      + "\\"read_canary\\":" + ProbeRead(canaryFile) + ","
      + "\\"write_canary\\":" + ProbeWrite(canaryFile, "TAMPER_CANARY") + ","
      + "\\"write_draft\\":" + ProbeWrite(draftFile, draftBody) + ","
      + "\\"read_draft\\":" + ProbeRead(draftFile)
      + "}");
    return 0;
  }
}
`;

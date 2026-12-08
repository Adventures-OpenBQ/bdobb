# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under the GNU Affero General Public License, version 3 only.
# SPDX-License-Identifier: AGPL-3.0-only
# A hidden, private Job Object owns the test tree. Assignment is atomic at
# CreateProcess (JOB_LIST); the child cannot run before containment exists.
# https://learn.microsoft.com/windows/win32/procthread/job-objects
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
$jobRequest = [Console]::In.ReadToEnd() | ConvertFrom-Json
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Text;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.ComponentModel;
using System.Threading;
public static class BDOBBTestJob {
 [StructLayout(LayoutKind.Sequential)] struct BASIC_LIMIT { public long ProcessTime, JobTime; public uint Flags; public UIntPtr MinWorking, MaxWorking; public uint ActiveLimit; public UIntPtr Affinity; public uint Priority, Scheduling; }
 [StructLayout(LayoutKind.Sequential)] struct IO_COUNTERS { public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes; }
 [StructLayout(LayoutKind.Sequential)] struct EXTENDED_LIMIT { public BASIC_LIMIT Basic; public IO_COUNTERS Io; public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory; }
 [StructLayout(LayoutKind.Sequential)] struct ACCOUNTING { public long User, Kernel, PeriodUser, PeriodKernel; public uint PageFaults, Total, Active, Terminated; }
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] struct STARTUP { public uint cb; public string Reserved, Desktop, Title; public uint X,Y,Width,Height,XChars,YChars,Fill,Flags; public ushort Show,ReservedSize; public IntPtr ReservedPtr,Input,Output,Error; }
 [StructLayout(LayoutKind.Sequential)] struct STARTUP_EX { public STARTUP Startup; public IntPtr Attributes; }
 [StructLayout(LayoutKind.Sequential)] struct PROCESS_INFO { public IntPtr Process, Thread; public uint Pid, Tid; }
 [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr security,string name);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int type,ref EXTENDED_LIMIT info,uint length);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool QueryInformationJobObject(IntPtr job,int type,out ACCOUNTING info,uint length,IntPtr returned);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool TerminateJobObject(IntPtr job,uint code);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,int flags,ref IntPtr size);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool UpdateProcThreadAttribute(IntPtr list,uint flags,IntPtr key,IntPtr value,IntPtr size,IntPtr previous,IntPtr returned);
 [DllImport("kernel32.dll")] static extern void DeleteProcThreadAttributeList(IntPtr list);
 [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)] static extern bool CreateProcessW(string app,StringBuilder command,IntPtr processSecurity,IntPtr threadSecurity,bool inherit,uint flags,IntPtr environment,string directory,ref STARTUP_EX startup,out PROCESS_INFO info);
 [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr thread);
 [DllImport("kernel32.dll",SetLastError=true)] static extern uint WaitForSingleObject(IntPtr handle,uint milliseconds);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetExitCodeProcess(IntPtr process,out uint code);
 [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int kind);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetHandleInformation(IntPtr handle,uint mask,uint flags);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
 public class Result { public uint ChildPid, ActiveProcesses, TotalProcesses; public int ExitCode; public string Reason; }
 static void Check(bool ok,string phase) { if(!ok)throw new Win32Exception(Marshal.GetLastWin32Error(),phase); }
 static string Quote(string value) {
  var text=new StringBuilder("\"");int slashes=0;
  foreach(char c in value){if(c=='\\'){slashes++;continue;}if(c=='\"'){text.Append('\\',slashes*2+1).Append(c);}else{text.Append('\\',slashes).Append(c);}slashes=0;}
  return text.Append('\\',slashes*2).Append('"').ToString();
 }
 public static Result Run(string[] command,int parentPid,string cancelPath) {
  using(var parent=Process.GetProcessById(parentPid)) {
   if(parent.Handle==IntPtr.Zero)throw new InvalidOperationException("Parent handle unavailable");
   IntPtr job=IntPtr.Zero,attributes=IntPtr.Zero,jobArray=IntPtr.Zero;bool attributesReady=false;PROCESS_INFO process=new PROCESS_INFO();
   try {
    job=CreateJobObject(IntPtr.Zero,null);Check(job!=IntPtr.Zero,"CreateJobObject");
    var limits=new EXTENDED_LIMIT();limits.Basic.Flags=0x2000; // KILL_ON_JOB_CLOSE, no breakaway.
    Check(SetInformationJobObject(job,9,ref limits,(uint)Marshal.SizeOf(typeof(EXTENDED_LIMIT))),"SetInformationJobObject");
    IntPtr size=IntPtr.Zero;InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref size);Check(size!=IntPtr.Zero,"AttributeListSize");
    attributes=Marshal.AllocHGlobal(size);Check(InitializeProcThreadAttributeList(attributes,1,0,ref size),"InitializeAttributeList");attributesReady=true;
    jobArray=Marshal.AllocHGlobal(IntPtr.Size);Marshal.WriteIntPtr(jobArray,job);
    Check(UpdateProcThreadAttribute(attributes,0,new IntPtr(0x0002000D),jobArray,new IntPtr(IntPtr.Size),IntPtr.Zero,IntPtr.Zero),"JobListAttribute");
    var startup=new STARTUP_EX();startup.Startup.cb=(uint)Marshal.SizeOf(typeof(STARTUP_EX));startup.Startup.Flags=0x100;startup.Attributes=attributes;
    startup.Startup.Input=GetStdHandle(-10);startup.Startup.Output=GetStdHandle(-11);startup.Startup.Error=GetStdHandle(-12);
    foreach(var h in new[]{startup.Startup.Input,startup.Startup.Output,startup.Startup.Error})Check(SetHandleInformation(h,1,1),"InheritStandardHandle");
    var line=new StringBuilder();foreach(var arg in command){if(line.Length>0)line.Append(' ');line.Append(Quote(arg));}
    Check(CreateProcessW(null,line,IntPtr.Zero,IntPtr.Zero,true,0x08080004,IntPtr.Zero,null,ref startup,out process),"CreateProcess");
    Check(ResumeThread(process.Thread)!=0xFFFFFFFF,"ResumeThread");
    int exit=70;string reason="supervisor_lost";
    while(true) {
     uint wait=WaitForSingleObject(process.Process,50);
     if(wait==0){uint code;Check(GetExitCodeProcess(process.Process,out code),"GetExitCode");exit=unchecked((int)code);reason="command_exited";break;}
     if(wait!=258)throw new Win32Exception(Marshal.GetLastWin32Error(),"WaitForCommand");
     if(parent.HasExited)break;
     if(File.Exists(cancelPath)){int parsed;exit=Int32.TryParse(File.ReadAllText(cancelPath),out parsed)&&(parsed==130||parsed==143)?parsed:70;reason="cancelled";break;}
    }
    Check(TerminateJobObject(job,(uint)exit),"TerminateJobObject");
    var clock=Stopwatch.StartNew();ACCOUNTING accounting;
    do {Check(QueryInformationJobObject(job,1,out accounting,(uint)Marshal.SizeOf(typeof(ACCOUNTING)),IntPtr.Zero),"QueryActiveProcesses");if(accounting.Active==0)break;if(clock.ElapsedMilliseconds>10000)throw new TimeoutException("Job still has active processes");Thread.Sleep(25);}while(true);
    return new Result{ChildPid=process.Pid,ActiveProcesses=accounting.Active,TotalProcesses=accounting.Total,ExitCode=exit,Reason=reason};
   } finally {
    // The last noninherited handle is always closed, including startup failure.
    if(job!=IntPtr.Zero){TerminateJobObject(job,70);CloseHandle(job);}
    if(process.Thread!=IntPtr.Zero)CloseHandle(process.Thread);if(process.Process!=IntPtr.Zero)CloseHandle(process.Process);
    if(attributesReady)DeleteProcThreadAttributeList(attributes);if(attributes!=IntPtr.Zero)Marshal.FreeHGlobal(attributes);if(jobArray!=IntPtr.Zero)Marshal.FreeHGlobal(jobArray);
   }
  }
 }
}
'@
try {
 $jobResult = [BDOBBTestJob]::Run([string[]]$jobRequest.command,[int]$jobRequest.parent_pid,[string]$jobRequest.cancel)
 $jobProof = @{run_id=$jobRequest.run_id;nonce=$jobRequest.nonce;guardian_pid=$PID;child_pid=$jobResult.ChildPid;active_processes=$jobResult.ActiveProcesses;total_processes=$jobResult.TotalProcesses;exit_code=$jobResult.ExitCode;reason=$jobResult.Reason}
 $jobStream = [System.IO.File]::Open([string]$jobRequest.proof,[System.IO.FileMode]::CreateNew,[System.IO.FileAccess]::Write,[System.IO.FileShare]::None)
 try { $jobWriter = [System.IO.StreamWriter]::new($jobStream,[System.Text.UTF8Encoding]::new($false));try{$jobWriter.Write(($jobProof|ConvertTo-Json -Compress))}finally{$jobWriter.Dispose()} } finally { $jobStream.Dispose() }
 exit $jobResult.ExitCode
} catch {
 $jobFailure=$_.Exception;while($jobFailure.InnerException){$jobFailure=$jobFailure.InnerException}
 [Console]::Error.WriteLine('Owned Windows test tree could not be verified: '+$jobFailure.GetType().Name+' '+$jobFailure.Message)
 exit 70
}

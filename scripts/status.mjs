import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
const read=p=>JSON.parse(readFileSync(p,'utf8').replace(/^\uFEFF/,''));
const folder=process.argv[2];
if(!folder)throw Error('Run Check.cmd to resolve the installation path.');
function running(pid){
  if(!Number.isSafeInteger(pid)||pid<=0)return false;
  try{process.kill(pid,0);return true}catch{return false}
}
function check(){
  if(!existsSync(join(folder,'Appshot.exe')))return '尚未安装。请双击 Install.cmd。';
  const host=read(join(folder,'host.json'));
  if(!host.python||!existsSync(host.python)||!existsSync(join(folder,'snapshot.py')))
    return '图文快照组件缺失。请运行新版 Install.cmd 重新检测本机 Python 并更新。';
  const c=read(join(homedir(),'.gemini','config','config.json'));
  if(!c.plugins?.['appshot-ctrl']?.enabled||c.sidecars?.['appshot-ctrl/capture']?.enabled===false)return '插件已停用，请在反重力中启用应用快照。';
  if(!existsSync(join(folder,'status.json')))return '请用 Start.cmd 打开反重力，稍等几秒后再检查。';
  const s=read(join(folder,'status.json'));
  if(!running(s.bridge)||!running(s.helper))return '快照程序当前未运行。请通过 Start.cmd 启动或重启反重力。';
  if(['ready','attached'].includes(s.status)&&running(s.host))
    return '已就绪。切到其他软件，按 '+(s.shortcut||'左 Ctrl + 右 Ctrl')+' 截图。'+
      (s.newAfter60s?'超过 60 秒未操作，下次截图新建对话。有草稿时留在当前对话。':'始终添加到当前对话。')+
      '点反重力输入框旁的相机或双击 Settings.cmd 可更改设置。';
  if(s.status==='waiting-for-chat')return '已连接反重力。请打开一个能输入消息的对话。';
  if(s.status==='waiting-for-debugger')return '请保存工作并完全退出反重力，再通过 Start.cmd 打开桌面版。';
  return '当前正在连接，请稍后再试。状态为 '+s.status;
}
try{console.log(check())}catch{console.log('暂时无法读取状态，请稍后重试。')}

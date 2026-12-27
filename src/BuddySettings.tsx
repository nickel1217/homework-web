import { useEffect, useRef, useState } from "react";
import { MessageCircleHeart, ShieldCheck } from "lucide-react";
import {
  dailyChoices, defaultBuddy, disableBuddy, minuteChoices, saveBuddy, tutorChoices,
  type BuddyConfig, type BuddyRules,
} from "./buddy";

type Props = {
  family:string;
  current?:BuddyConfig;
  savedCode:string;
  onChange:(next?:BuddyConfig)=>void;
};

export function BuddySettings({family,current,savedCode,onChange}:Props) {
  const [draft,setDraft]=useState<BuddyRules>(current??defaultBuddy);
  const [code,setCode]=useState("");
  const [consent,setConsent]=useState(false);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const request=useRef<AbortController|null>(null);
  useEffect(()=>{setDraft(current??defaultBuddy);setConsent(false);},[current]);
  useEffect(()=>()=>request.current?.abort(),[]);

  async function update(enable:boolean) {
    if (request.current || (!current && (!consent || !enable))) return;
    const ctl=new AbortController();
    request.current=ctl;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (enable) {
        const next=await saveBuddy(family,draft,code.trim()||savedCode,ctl.signal);
        onChange(next);
        setNotice("已保存。伙伴累计学习满 7 天破壳后，即可在首页聊天和整理作业。");
      } else if (current) {
        await disableBuddy(family,current,ctl.signal);
        onChange(undefined);
        setNotice("本机 AI 聊天已关闭，成长记录和互动不受影响。");
      }
      setCode("");
    } catch (e) {
      setError(e instanceof Error?e.message:"未能确认，请联网后重试。");
    } finally {
      request.current=null;
      setBusy(false);
    }
  }

  return <fieldset disabled={busy} className="min-w-0 space-y-3">
    <div className="theme-secondary-surface rounded-2xl p-4">
      <strong className="flex items-center gap-2"><MessageCircleHeart size={21}/>本机聊天 · {current?"已开启":"未开启"}</strong>
      <p className="mt-1 text-sm leading-6">累计学习 7 天破壳后，伙伴可以陪孩子安排学习、整理作业草稿。核对确认后才会加入计划。AI 可能出错，请家长陪同使用。伙伴不能改积分、发奖励或代为打卡。</p>
    </div>
    <div className="grid gap-3 sm:grid-cols-3">
      <label className="font-bold">每天最多
        <select className="input mt-1 w-full" value={draft.daily} onChange={e=>setDraft({...draft,daily:Number(e.target.value)})}>
          {dailyChoices.map(n=><option key={n} value={n}>{n} 次</option>)}
        </select>
      </label>
      <label className="font-bold">连续对话
        <select className="input mt-1 w-full" value={draft.minutes} onChange={e=>setDraft({...draft,minutes:Number(e.target.value)})}>
          {minuteChoices.map(n=><option key={n} value={n}>{n} 分钟</option>)}
        </select>
      </label>
      <label className="font-bold">作业辅导
        <select className="input mt-1 w-full" value={draft.tutor} onChange={e=>setDraft({...draft,tutor:e.target.value as BuddyRules["tutor"]})}>
          {Object.entries(tutorChoices).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
      </label>
    </div>
    <label className="flex items-center gap-2 font-bold">
      <input className="h-5 w-5" type="checkbox" checked={draft.fun} onChange={e=>setDraft({...draft,fun:e.target.checked})}/>
      允许趣味闲聊（专注计时期间除外）
    </label>
    <p className="text-sm leading-6 text-slate-600">从首次提问计时，到时休息 5 分钟。所有设备合计每天最多 300 次，北京时间零点重置。发问会占用次数，调用 DeepSeek 按用量计费。</p>
    <div className="rounded-2xl bg-slate-50 p-3 text-sm leading-6 text-slate-600">
      <strong className="flex items-center gap-1 text-slate-800"><ShieldCheck size={18}/>只读对话 · 不保存聊天记录</strong>
      聊天时，本次提问、最近两轮对话和学习摘要可能发送给 DeepSeek。「记作业」只发送本次输入。应用记录调用次数和 Token 用量，不保存对话原文。积分与心愿差额仅由应用处理。请勿输入个人信息。
      <a className="underline" href="https://cdn.deepseek.com/policies/zh-CN/deepseek-open-platform-privacy-policy.html" target="_blank" rel="noopener noreferrer">查看服务商隐私政策</a>
    </div>
    <label className="block font-bold">家庭识别码
      <input className="input mt-1 w-full" type="password" autoComplete="off" maxLength={128}
        value={code} onChange={e=>setCode(e.target.value)}
        placeholder={savedCode?"留空使用拍照识别已保存的识别码":"与拍照识别相同，不是 API Key"}/>
    </label>

    {!current && <label className="flex items-start gap-2 text-sm font-bold leading-6">
      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={consent} onChange={e=>setConsent(e.target.checked)}/>
      我是监护人，已了解上述数据处理方式，同意在本机开启 AI 对话。
    </label>}
    <div className="flex flex-wrap gap-2">
      <button className="primary-button" type="button" disabled={busy || (!current && !consent) || !(code.trim()||savedCode)} onClick={()=>void update(true)}>
        {busy?"正在确认…":current?"保存对话设置":"验证并开启 AI 伙伴"}
      </button>
      {current && <button className="secondary-button" type="button" onClick={()=>void update(false)}>关闭本机 AI 聊天</button>}
    </div>
    {notice && <p role="status" className="text-sm font-bold text-emerald-700">{notice}</p>}
    {error && <p role="alert" className="text-sm font-bold text-red-700">{error}</p>}
  </fieldset>;
}

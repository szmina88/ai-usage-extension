// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import React, { useEffect, useRef, useState } from 'react';
import type { Translator } from '../shared/i18n';
import type { ResolvedLanguage } from '../shared/types';
import { customWindow } from '../shared/customAnalytics';

type Field = 'start' | 'end';
type Props = {
  start: string; end: string; today: string; busy: boolean;
  lang: ResolvedLanguage; t: Translator;
  onChange: (field: Field, value: string) => void;
};

function shift(date: string, months: number, days = 0) {
  const value = new Date(date);
  value.setUTCMonth(value.getUTCMonth() + months);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0,10);
}

export function RangeCalendar({start,end,today,busy,lang,t,onChange}: Props) {
  const [active,setActive] = useState<Field | null>(null);
  const [month,setMonth] = useState(today.slice(0,7) + '-01');
  const root = useRef<HTMLDivElement>(null);
  const values = {start,end};
  const selected = active && values[active];
  const display = (field: Field) => {
    const value = values[field];
    setMonth((customWindow(value,value,today) ? value : today).slice(0,7) + '-01');
    setActive(field);
  };
  useEffect(() => {
    if (!active) return;
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setActive(null);
    };
    document.addEventListener('pointerdown',outside);
    document.addEventListener('focusin',outside);
    return () => {
      document.removeEventListener('pointerdown',outside);
      document.removeEventListener('focusin',outside);
    };
  },[active]);
  useEffect(() => { if (busy) setActive(null); }, [busy]);
  const close = () => {
    root.current?.querySelector<HTMLInputElement>('input[data-field="'+active+'"]')?.focus();
    setActive(null);
  };
  const choose = (date: string) => {
    if (!active) return;
    onChange(active,date);
    if (active === 'start' && date && end && date > end) onChange('end',date);
    close();
  };
  const offset = (new Date(month).getUTCDay()+6)%7;
  const size = Math.ceil((offset + new Date(shift(month,1,-1)).getUTCDate()) / 7)*7;
  const monthName = new Intl.DateTimeFormat(lang,{year:'numeric',month:'long',timeZone:'UTC'});
  const weekday = new Intl.DateTimeFormat(lang,{weekday:'narrow',timeZone:'UTC'});
  const minimum = active === 'end' && customWindow(start,start,today) ? start : '0001-01-01';
  const nav = (step: -12|-1|1|12) => {
    const next = shift(month,step);
    const label = t(step === -12 ? 'cal.prevYear' : step === 12 ? 'cal.nextYear' :
      step === 1 ? 'cal.nextMonth' : 'cal.prevMonth');
    const double = Math.abs(step) === 12;
    return <button type="button" aria-label={label} title={label}
      disabled={next > today || next.slice(0,7) < minimum.slice(0,7)}
      onClick={()=>setMonth(next)}>
      <svg aria-hidden="true" viewBox="0 0 20 20" className="glass-svg" style={{transform:step>0?'rotate(180deg)':undefined}}>
        <path d={double ? 'M10 5 5 10l5 5 M15 5l-5 5 5 5' : 'M12 5 7 10l5 5'}/>
      </svg>
    </button>;
  };
  return <div className="date-picker" ref={root} onKeyDown={e=>{
    if (e.key === 'Escape' && active) { e.preventDefault(); e.stopPropagation(); close(); }
  }}>
    {(['start','end'] as const).map(field=>{
      const label = t(field === 'start' ? 'range.start':'range.end');
      return <div key={field} className="date-field" data-open={active===field}>
        <span>{label}</span>
        <div className="date-box">
          <input aria-label={label} data-field={field} type="text" placeholder="YYYY/MM/DD" maxLength={10}
            autoComplete="off" required disabled={busy} value={values[field].replaceAll('-','/')}
            onClick={()=>display(field)}
            onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();display(field);}}}
            onChange={e=>{
              const value=e.target.value.replaceAll('/','-');
              onChange(field,value);
              if (customWindow(value,value,today)) setMonth(value.slice(0,7)+'-01');
            }}/>
          <button type="button" aria-label={label} aria-expanded={active===field} disabled={busy}
            onClick={()=>active===field ? setActive(null) : display(field)}>
            <svg aria-hidden="true" className="glass-svg" viewBox="0 0 24 24">
              <rect x="3" y="5" width="18" height="16" rx="4"/>
              <path d="M7 3v4m10-4v4M3 10h18M8 15l2.5 2.5 5-5"/>
            </svg>
          </button>
        </div>
      </div>;
    })}
    {active && <div className="date-sheet" role="group" aria-label={t(active==='start'?'range.start':'range.end')}>
      <div className="date-nav">
        {nav(-12)}{nav(-1)}
        <strong aria-live="polite">{monthName.format(new Date(month))}</strong>
        {nav(1)}{nav(12)}
      </div>
      <div className="date-grid">
        {Array.from({length:7},(_,i)=><span key={i}>{weekday.format(new Date(shift(month,0,i-offset)))}</span>)}
        {Array.from({length:size},(_,i)=>{
          const date = shift(month,0,i-offset);
          const inRange = date > start && date < end && !!start && !!end;
          return <button type="button" key={date} aria-label={date} aria-pressed={date===selected}
            aria-current={date===today?'date':undefined} disabled={date>today || date<minimum}
            data-adjacent={date.slice(0,7)!==month.slice(0,7)} data-range={inRange}
            data-edge={date===start || date===end} onClick={()=>choose(date)}>
            {Number(date.slice(-2))}
          </button>;
        })}
      </div>
      <div className="date-tools">
        <button type="button" onClick={()=>choose('')}>{t('cal.clear')}</button>
        <button type="button" onClick={()=>choose(today)}>{t('cal.today')}</button>
      </div>
    </div>}
  </div>;
}

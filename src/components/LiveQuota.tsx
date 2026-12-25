// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import React, { useEffect, useState } from 'react';
import type { Translator } from '../shared/i18n';
import type { UsageTelemetryV1 } from '../shared/telemetryTypes';
import { resetReminder } from '../shared/resetReminder';

const clock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
export function localStamp(date: string) {
  return Number.isFinite(Date.parse(date)) ? clock.format(new Date(date)) : '—';
}

export function useLiveQuota(enabled: boolean) {
  const [now, setNow] = useState(Date.now);
  const [connected, setConnected] = useState<boolean | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    async function refresh() {
      if (document.hidden || typeof chrome === 'undefined' || !chrome.tabs?.query) return;
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!disposed && tab?.id != null) {
          const reply = await chrome.tabs.sendMessage(tab.id, { type: 'USAGE_REQUEST_REFRESH', quick: true });
          if (!disposed) setConnected(reply?.ok === true);
        }
      } catch { if (!disposed) setConnected(false); }
    }
    const tick = () => setNow(Date.now());
    const wake = () => { tick(); void refresh(); };
    wake();
    const timer = setInterval(tick, 15000);
    const sync = setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', wake);
    return () => {
      disposed = true;
      clearInterval(timer);
      clearInterval(sync);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [enabled]);
  return { now, connected };
}

type Props = { data: UsageTelemetryV1; t: Translator; onOpen?: () => void };

function countdown(ms: number, t: Translator) {
  const minutes = Math.ceil(ms / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  return [days ? days + t('live.day') : '', hours ? hours + t('sky.hour') : '',
    minutes % 60 || minutes < 60 ? minutes % 60 + t('sky.minute') : ''].filter(Boolean).join(' ');
}

export function ResetReminderCard({ data, t, now, onOpen }: Props & { now: number }) {
  const { count, cards, level, left, progress, applicable } = resetReminder(data, now);
  if (!cards.length && count == null) return null;
  const warning = [t('common.normal'), t('live.soon'), t('live.warn'), t('live.urgent'), t('live.hour')][level];
  const date = cards[0]?.expiresAt;
  return (
    <section className="card reset-deadline" data-level={level}
      data-state={left === null ? 'missing' : level > 1 ? 'critical' : level ? 'low' : 'healthy'}>
      <div className="card-head">
        <div className="feature">
          <span className="icon">
            <svg viewBox="0 0 24 24" aria-hidden="true" className="glass-svg">
              <path d="M4 5h16M4 19h16M6 5v2q0 2 6 5-6 3-6 5v2m12-14v2q0 2-6 5 6 3 6 5v2M9 8h6m-5 8h4" />
            </svg>
          </span>
          <h3>{t('live.card')}{count !== null ? ' · ' + count : ''}</h3>
        </div>
        {left !== null && <span className="state">{warning}</span>}
        {left === null && <span className="deadline-empty">{t(count === 0 ? 'live.none' : 'live.noExpiry')}</span>}
      </div>
      {date && left !== null && <>
        <div className="measure">
          <strong className="value">{countdown(left, t)}</strong>
          {onOpen && <button type="button" className="sky-overview-link" onClick={onOpen}>
            {t('dash.openOverviewBtn')}
          </button>}
        </div>
        <div className="track" aria-hidden="true">
          <span className="fill" style={{ width: progress + '%' }} />
        </div>
        <div className="meta"><span>{t('live.first')}</span>
          <time dateTime={date}>{localStamp(date)} · UTC+8</time>
        </div>
        {applicable === 0 && <div className="deadline-empty">{t('dash.resetCardsHint', { total: count ?? '—', avail: 0 })}</div>}
        {cards.slice(1).map((c, i) => <div className="live-row" key={i}>
          <span>{localStamp(c.expiresAt!)} · UTC+8</span>
          <b>{countdown(Date.parse(c.expiresAt!) - now, t)}</b>
        </div>)}
      </>}
    </section>
  );
}

export function SubscriptionCard({ data, t, onOpen }: Props) {
  const sub = data.subscription;
  const topUp = data.topUp;
  if (!sub && !topUp) return null;
  const flag = (on: boolean | null) => on === null ? '—' : t(on ? 'common.enabled' : 'common.closed');
  const renewal = sub && sub.willRenew !== false && sub.active !== false && !sub.cancelsAt &&
    sub.renewsAt && Date.parse(sub.renewsAt) > Date.now()
    ? sub.renewsAt : null;
  return (
    <section className="card subscription-info">
      <div className="card-head">
        <h3>{t('live.sub')}</h3>
        <span className="deadline-empty">{t('live.zone')}</span>
      </div>
      {sub && <>
        {renewal && <div className="live-row"><span>{t('live.next')}</span><time dateTime={renewal}>{localStamp(renewal)}</time></div>}
        {sub.cancelsAt && <div className="live-row"><span>{t('live.cancel')}</span><time dateTime={sub.cancelsAt}>{localStamp(sub.cancelsAt)}</time></div>}
        <div className="live-row"><span>{t('live.expiry')}</span>
          <time dateTime={sub.expiresAt ?? undefined}>{sub.expiresAt ? localStamp(sub.expiresAt) : '—'}</time>
        </div>
      </>}
      <div className="live-switches">
        {sub && <span>{t('live.renew')} · {flag(sub.willRenew)}</span>}
        {topUp && <span>{t('live.topUp')} · {flag(topUp.enabled)}</span>}
        {!sub && onOpen && <button type="button" className="sky-overview-link" onClick={onOpen}>{t('dash.openOverviewBtn')}</button>}
      </div>
    </section>
  );
}

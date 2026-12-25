// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

// Only a short, single-line label is allowed across the page/extension boundary.
export function cleanThreadTitle(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const title = Array.from(value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ').trim()).slice(0, 240).join('');
  // The analytics page renders this placeholder while its summary request is pending.
  if (/^(?:无标题聊天|無標題聊天|無標題對話|未命名聊天|Untitled chat|無題のチャット|タイトルなしのチャット|제목 없는 채팅)$/i.test(title)) return;
  return title || undefined;
}

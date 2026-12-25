// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

export function modelName(slug: string) {
  return slug.replace(/-/g, ' ').replace(/^gpt (?=\d)/i, 'GPT-')
    .replace(/\bastra\b/gi, 'Astra').replace(/\bwm\b/gi, 'WM').trim();
}

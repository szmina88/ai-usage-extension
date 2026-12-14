// Copyright 2026 szmina
// SPDX-License-Identifier: Apache-2.0

import type { ResolvedLanguage } from './types';

type Notice = Record<'title' | 'purpose' | 'sync' | 'session' | 'policy' | 'review' | 'allow' | 'later' | 'inactive' | 'error' | 'ready' | 'revoke' | 'reload' | 'off', string>;

export const consentText: Record<ResolvedLanguage, Notice> = {
  "zh-CN": {
    "title": "允许读取用量吗？",
    "purpose": "仅在你同意并授予网站权限后，扩展才会在 ChatGPT、Gemini 和 Google One 读取用量、部分响应、姓名、邮箱、头像、套餐及个人和家庭点数活动，用于显示和区分账号的用量。",
    "sync": "扩展可使用当前登录状态自动请求更新，必要时短暂打开后台标签页。网页中的其他脚本可能看到同一页面内传递的消息。请先确认服务允许自动读取。",
    "session": "用量和账号信息只保留在这次浏览器会话中。授权和偏好会保留。你手动导出的 JSON 可能含有个人信息，需单独删除。",
    "policy": "阅读隐私政策",
    "review": "查看并授权",
    "allow": "同意并申请网站权限",
    "later": "暂不启用",
    "inactive": "尚未启用，未读取网站数据。",
    "error": "授权未完成。请检查网站权限后重试。",
    "ready": "已授权。请刷新已打开的相关网页。",
    "revoke": "停止读取并清除会话数据",
    "reload": "撤回后，请刷新原来打开的相关网页。",
    "off": "停用后不会读取网站数据。你可以随时重新选择。"
  },
  "zh-TW": {
    "title": "允許讀取用量嗎？",
    "purpose": "只有在你同意並授予網站權限後，擴充功能才會讀取 ChatGPT、Gemini 和 Google One 的用量、部分回應、姓名、電子郵件、頭像、方案及個人和家庭點數活動，用於顯示和區分不同帳戶的用量。",
    "sync": "擴充功能可使用目前的登入狀態自動要求更新，必要時會短暫開啟背景分頁。同一頁面中的其他指令碼可能看到頁面訊息。請先確認服務允許自動讀取。",
    "session": "用量與帳戶資訊只會保留在這次瀏覽器工作階段。授權和偏好設定會保留。手動匯出的 JSON 可能包含個人資料，請另行刪除。",
    "policy": "閱讀隱私權政策",
    "review": "查看並授權",
    "allow": "同意並要求網站權限",
    "later": "暫不啟用",
    "inactive": "尚未啟用，未讀取網站資料。",
    "error": "授權尚未完成。請檢查網站權限後重試。",
    "ready": "已授權。請重新整理已開啟的相關網頁。",
    "revoke": "停止讀取並清除本次資料",
    "reload": "撤銷後，請重新整理已開啟的相關網頁。",
    "off": "停用後不會讀取網站資料，你可以隨時重新選擇。"
  },
  "en": {
    "title": "Allow access to your usage?",
    "purpose": "Only after you agree and grant site access can the extension read usage, selected responses, names, emails, avatars, plans and individual or family credit activity on ChatGPT, Gemini and Google One. This lets you see usage for the right account.",
    "sync": "Updates may use your current sign-in automatically and briefly open a background tab. Other scripts on the same page can see messages sent within that page. Check that automated access is permitted.",
    "session": "Usage and account details last only for this browser session. Your choice and preferences persist. JSON files you export may contain personal data. Delete them separately.",
    "policy": "Read the privacy policy",
    "review": "Review access",
    "allow": "Agree and request site access",
    "later": "Not now",
    "inactive": "The extension is off. No site data was read.",
    "error": "Access is incomplete. Check site permissions and try again.",
    "ready": "Access granted. Reload open provider tabs.",
    "revoke": "Stop access and clear session data",
    "reload": "After revoking access, reload previously open provider tabs.",
    "off": "Site access is off. You can review this choice at any time."
  },
  "ja": {
    "title": "使用量の読み取りを許可しますか？",
    "purpose": "同意してサイトへのアクセスを許可すると、ChatGPT、Gemini、Google One の使用量、一部の応答、名前、メールアドレス、画像、プラン、個人や家族のクレジット履歴を読み取り、アカウント別に使用量を表示します。",
    "sync": "ログイン状態を使って自動更新し、一時的にバックグラウンドタブを開く場合があります。ページ内のメッセージは同じページのスクリプトからも見える場合があります。自動取得が許可されていることをご確認ください。",
    "session": "使用量とアカウント情報は現在のセッション中のみ保持します。許可と設定は残ります。手動で保存した JSON には個人情報が含まれる場合があります。別途削除してください。",
    "policy": "プライバシーポリシー",
    "review": "アクセスを確認",
    "allow": "同意してサイトへのアクセスを要求",
    "later": "今は許可しない",
    "inactive": "無効です。サイトのデータは読み取っていません。",
    "error": "許可が完了していません。サイト権限を確認して再試行してください。",
    "ready": "許可しました。開いている対象ページを更新してください。",
    "revoke": "アクセスを停止しセッションデータを削除",
    "reload": "取り消した後は、開いていた対象ページを更新してください。",
    "off": "アクセスは無効です。いつでも設定を見直せます。"
  },
  "ko": {
    "title": "사용량을 읽도록 허용할까요?",
    "purpose": "동의 후 사이트 권한을 허용하면 ChatGPT, Gemini, Google One에서 사용량, 일부 응답, 이름, 이메일, 프로필 사진, 요금제 및 개인과 가족의 크레딧 활동을 읽어 계정별 사용량을 표시합니다.",
    "sync": "현재 로그인 상태로 자동 업데이트를 요청하고 잠시 백그라운드 탭을 열 수 있습니다. 같은 페이지의 다른 스크립트에서 페이지 내 메시지를 볼 수 있습니다. 자동 조회가 허용되는지 먼저 확인하세요.",
    "session": "사용량과 계정 정보는 현재 브라우저 세션 동안만 보관합니다. 동의 여부와 설정은 유지됩니다. 직접 내보낸 JSON 파일에 개인 정보가 포함될 수 있으니 따로 삭제하세요.",
    "policy": "개인정보처리방침",
    "review": "권한 확인",
    "allow": "동의하고 사이트 권한 요청",
    "later": "나중에",
    "inactive": "사용 중지 상태입니다. 사이트 데이터를 읽지 않았습니다.",
    "error": "권한을 확인하고 다시 시도하세요.",
    "ready": "허용되었습니다. 열려 있는 관련 페이지를 새로고침하세요.",
    "revoke": "조회 중지 및 세션 데이터 삭제",
    "reload": "권한을 취소한 후 열려 있는 관련 페이지를 새로고침하세요.",
    "off": "조회가 꺼져 있습니다. 언제든지 다시 선택할 수 있습니다."
  }
};

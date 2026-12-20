// 同期（Supabase）の接続先。ここに書くのは公開してよい値だけ（Project URL と Publishable key）。
// Secret key（service_role）は絶対に書かない。空のあいだは、アカウントと同期の欄そのものを表示しない。
// 使い始めるとき：supabase/schema.sql と guard.sql を実行してから、下の2つを入れる（README の「アカウントと同期」）
export const FILE_VERSION = '0.1.0';
export const SUPABASE_URL = '';
export const SUPABASE_KEY = '';

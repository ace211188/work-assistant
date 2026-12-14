-- 早上啟發多一種形式：story（真實人物或歷史事件的故事）
alter table public.pa_thoughts drop constraint pa_thoughts_format_check;
alter table public.pa_thoughts add constraint pa_thoughts_format_check
  check (format in ('question', 'article', 'direction', 'concept', 'story'));

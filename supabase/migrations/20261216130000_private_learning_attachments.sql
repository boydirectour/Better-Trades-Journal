insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'learning-attachments',
  'learning-attachments',
  false,
  10485760,
  array['image/png', 'image/jpeg', 'image/webp', 'application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users can read their own learning attachments"
  on storage.objects;
create policy "Users can read their own learning attachments"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'learning-attachments'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and (storage.foldername(name))[2] in ('ideas', 'mistakes')
    and array_length(storage.foldername(name), 1) = 3
  );

drop policy if exists "Users can upload their own learning attachments"
  on storage.objects;
create policy "Users can upload their own learning attachments"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'learning-attachments'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and (storage.foldername(name))[2] in ('ideas', 'mistakes')
    and array_length(storage.foldername(name), 1) = 3
  );

drop policy if exists "Users can update their own learning attachments"
  on storage.objects;
create policy "Users can update their own learning attachments"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'learning-attachments'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and (storage.foldername(name))[2] in ('ideas', 'mistakes')
    and array_length(storage.foldername(name), 1) = 3
  )
  with check (
    bucket_id = 'learning-attachments'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and (storage.foldername(name))[2] in ('ideas', 'mistakes')
    and array_length(storage.foldername(name), 1) = 3
  );

drop policy if exists "Users can delete their own learning attachments"
  on storage.objects;
create policy "Users can delete their own learning attachments"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'learning-attachments'
    and (storage.foldername(name))[1] = (select auth.uid()::text)
    and (storage.foldername(name))[2] in ('ideas', 'mistakes')
    and array_length(storage.foldername(name), 1) = 3
  );

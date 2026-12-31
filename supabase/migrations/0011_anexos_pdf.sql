-- Recibos e notas passam a aceitar PDF além de foto; limite de 10 MB por arquivo. Quem vê cada arquivo não muda.
update storage.buckets set file_size_limit = 10485760, allowed_mime_types = array['image/jpeg', 'application/pdf'] where id in ('recibos', 'notas');

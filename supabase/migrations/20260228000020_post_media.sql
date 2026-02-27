-- ============================================================
-- Post Media Support
-- Migration: 20260228000020_post_media.sql
-- Adds media_urls column to posts table and creates
-- the post-media Supabase Storage bucket with RLS policies.
-- ============================================================

-- 1. Add media_urls column to posts
ALTER TABLE posts
  ADD COLUMN IF NOT EXISTS media_urls TEXT[] DEFAULT '{}';

-- 2. Create post-media storage bucket (public, 50MB limit)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'post-media',
  'post-media',
  true,
  52428800, -- 50 MB
  ARRAY[
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'video/mp4',
    'video/quicktime',
    'video/webm'
  ]
)
ON CONFLICT (id) DO NOTHING;

-- 3. Storage RLS: anyone can read public media
CREATE POLICY "Public read post media"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'post-media');

-- 4. Storage RLS: authenticated users can upload into their own folder
CREATE POLICY "Users can upload own post media"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'post-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- 5. Storage RLS: users can delete their own uploads
CREATE POLICY "Users can delete own post media"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'post-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

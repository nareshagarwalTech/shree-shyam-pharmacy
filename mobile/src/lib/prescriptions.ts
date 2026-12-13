import { PRESCRIPTION_BUCKET, supabase } from '@/lib/supabase';

export interface PickedImage {
  uri: string;
  mimeType?: string | null;
}

/**
 * Uploads picked files to <uid>/[<folder>/]<timestamp>-<n>.<ext> and returns
 * storage paths. Order photos go in the user's root folder, locker files in
 * <uid>/records/ (the only place customers may delete from).
 */
export async function uploadPrescriptions(userId: string, images: PickedImage[], folder?: 'records' | 'chat' | 'receipts'): Promise<string[]> {
  const stamp = Date.now();
  const paths: string[] = [];
  for (const [i, img] of images.entries()) {
    const contentType = img.mimeType ?? 'image/jpeg';
    const ext = contentType === 'application/pdf' ? 'pdf' : (contentType.split('/')[1]?.replace('jpeg', 'jpg') ?? 'jpg');
    const path = `${userId}/${folder ? `${folder}/` : ''}${stamp}-${i + 1}.${ext}`;
    const body = await (await fetch(img.uri)).arrayBuffer();
    const { error } = await supabase.storage.from(PRESCRIPTION_BUCKET).upload(path, body, { contentType });
    if (error) throw new Error(`Could not upload prescription: ${error.message}`);
    paths.push(path);
  }
  return paths;
}

export async function signedPrescriptionUrls(paths: string[]): Promise<string[]> {
  if (paths.length === 0) return [];
  const { data } = await supabase.storage.from(PRESCRIPTION_BUCKET).createSignedUrls(paths, 60 * 30);
  return (data ?? []).map((d) => d.signedUrl).filter((u): u is string => Boolean(u));
}

export function isPdf(path: string): boolean {
  return path.toLowerCase().split('?')[0].endsWith('.pdf');
}

import { supabase } from "../lib/supabase";

const bucketName = "learning-attachments";
const allowedTypes = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
]);

export const MAX_LEARNING_ATTACHMENT_SIZE = 10 * 1024 * 1024;
export const LEARNING_ATTACHMENT_ACCEPT =
  "image/png,image/jpeg,image/webp,application/pdf";

export type LearningAttachmentScope = "ideas" | "mistakes";

export type LearningAttachment = {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  storagePath: string;
};

export function validateLearningAttachment(file: File): string | null {
  if (!allowedTypes.has(file.type)) {
    return "Choose a PNG, JPEG, WebP, or PDF file.";
  }
  if (file.size === 0) return "The file is empty.";
  if (file.size > MAX_LEARNING_ATTACHMENT_SIZE) {
    return "Files must be 10 MB or smaller.";
  }
  return null;
}

export async function uploadLearningAttachments(
  scope: LearningAttachmentScope,
  recordId: string,
  files: File[],
): Promise<LearningAttachment[]> {
  if (files.length === 0) return [];
  const client = supabase;
  if (!client) throw new Error("Cloud file storage is not configured.");

  const { data, error: userError } = await client.auth.getUser();
  if (userError) throw new Error(userError.message);
  if (!data.user) throw new Error("Sign in before uploading synced files.");

  const attachments: LearningAttachment[] = [];
  try {
    for (const file of files) {
      const validationError = validateLearningAttachment(file);
      if (validationError) {
        throw new Error(`${file.name}: ${validationError}`);
      }

      const id = crypto.randomUUID();
      const storagePath = `${data.user.id}/${scope}/${recordId}/${id}`;
      const { error } = await client.storage
        .from(bucketName)
        .upload(storagePath, file, {
          cacheControl: "3600",
          contentType: file.type,
          upsert: false,
        });
      if (error) {
        throw new Error(`Could not upload ${file.name}: ${error.message}`);
      }
      attachments.push({
        id,
        name: file.name,
        size: file.size,
        mimeType: file.type,
        storagePath,
      });
    }
    return attachments;
  } catch (error) {
    const uploadedPaths = attachments.map((attachment) => attachment.storagePath);
    if (uploadedPaths.length > 0) {
      const { error: cleanupError } = await client.storage
        .from(bucketName)
        .remove(uploadedPaths);
      if (cleanupError) {
        throw new Error(
          `${String(error)}; could not clean up partially uploaded files: ${cleanupError.message}`,
        );
      }
    }
    throw error;
  }
}

export async function downloadLearningAttachment(
  storagePath: string,
): Promise<Blob> {
  const client = supabase;
  if (!client) throw new Error("Cloud file storage is not configured.");
  const { data, error } = await client.storage
    .from(bucketName)
    .download(storagePath);
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteLearningAttachment(
  storagePath: string,
): Promise<void> {
  const client = supabase;
  if (!client) throw new Error("Cloud file storage is not configured.");
  const { error } = await client.storage
    .from(bucketName)
    .remove([storagePath]);
  if (error) throw new Error(error.message);
}

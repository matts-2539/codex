import { deleteObject, getBlob, getDownloadURL, ref, uploadBytesResumable } from "firebase/storage";
import { storage } from "../config/firebase";

export async function getPublicUrl(path: string) {
  if (!path) return "";
  return getDownloadURL(ref(storage, path));
}

export async function getPrivateBlobUrl(path: string) {
  const blob = await getBlob(ref(storage, path));
  return URL.createObjectURL(blob);
}

export async function downloadPrivateStorageFile(path: string, filename: string) {
  const blob = await getBlob(ref(storage, path));
  const url = URL.createObjectURL(blob);
  triggerDownload(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function triggerDownload(url: string, filename: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

export function forceBrowserDownload(url: string) {
  const iframe = document.createElement("iframe");
  iframe.style.display = "none";
  iframe.src = url;
  document.body.appendChild(iframe);
  window.setTimeout(() => iframe.remove(), 5000);
}

export function uploadFile(path: string, fileOrBlob: Blob, contentType: string, onProgress?: (progress: number) => void) {
  const task = uploadBytesResumable(ref(storage, path), fileOrBlob, {
    contentType,
    cacheControl: "private, max-age=300",
  });

  return new Promise<void>((resolve, reject) => {
    task.on(
      "state_changed",
      (snapshot) => {
        const progress = snapshot.totalBytes
          ? Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
          : 0;
        onProgress?.(progress);
      },
      reject,
      () => resolve(),
    );
  });
}

export async function deleteStoragePath(path: string) {
  if (!path) return;
  await deleteObject(ref(storage, path));
}

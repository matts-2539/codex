import { httpsCallable } from "firebase/functions";
import { functions } from "../config/firebase";
import type { GalleryUser, PasscodeAccessResponse, UserRole, ZipResponse } from "../types";

export async function ensureCurrentUserProfile() {
  const callable = httpsCallable(functions, "ensureCurrentUserProfile");
  return callable();
}

export async function validateAlbumPasscode(albumId: string, passcode: string) {
  const callable = httpsCallable<{ albumId: string; passcode: string }, PasscodeAccessResponse>(
    functions,
    "validateAlbumPasscode",
  );
  const result = await callable({ albumId, passcode });
  return result.data;
}

export async function requestAlbumAccountAccess(albumId: string) {
  const callable = httpsCallable<{ albumId: string }, PasscodeAccessResponse>(functions, "getAlbumAccountAccess");
  const result = await callable({ albumId });
  return result.data;
}

export async function requestAlbumZip(albumId: string, passcode?: string, photoIds?: string[]) {
  const callable = httpsCallable<{ albumId: string; passcode?: string; photoIds?: string[] }, ZipResponse>(
    functions,
    "createAlbumZip",
  );
  const result = await callable({ albumId, passcode, photoIds });
  return result.data;
}

export async function requestPhotoDownloadUrl(albumId: string, photoId: string) {
  const callable = httpsCallable<{ albumId: string; photoId: string }, ZipResponse>(functions, "createPhotoDownloadUrl");
  const result = await callable({ albumId, photoId });
  return result.data;
}

export async function createManagedUser(input: {
  email: string;
  displayName: string;
  password: string;
  role: Exclude<UserRole, "owner">;
  allAccess: boolean;
  allowedAlbumIds: string[];
  allowedCategoryIds: string[];
}) {
  const callable = httpsCallable(functions, "createOwnerManagedUser");
  return callable(input);
}

export async function updateManagedUser(input: {
  uid: string;
  displayName: string;
  role: Exclude<UserRole, "owner">;
  allAccess: boolean;
  allowedAlbumIds: string[];
  allowedCategoryIds: string[];
}) {
  const callable = httpsCallable(functions, "updateManagedUser");
  return callable(input);
}

export async function deleteManagedUser(uid: string) {
  const callable = httpsCallable(functions, "deleteManagedUser");
  return callable({ uid });
}

export async function createAlbumPasscode(albumId: string, label: string, passcode: string) {
  const callable = httpsCallable(functions, "createAlbumPasscode");
  return callable({ albumId, label, passcode });
}

export async function setAlbumPasscodeActive(albumId: string, passcodeId: string, active: boolean) {
  const callable = httpsCallable(functions, "setAlbumPasscodeActive");
  return callable({ albumId, passcodeId, active });
}

export async function deleteAlbumPasscode(albumId: string, passcodeId: string) {
  const callable = httpsCallable(functions, "deleteAlbumPasscode");
  return callable({ albumId, passcodeId });
}

export async function deleteAlbumDeep(albumId: string) {
  const callable = httpsCallable(functions, "deleteAlbumDeep");
  return callable({ albumId });
}

export async function copyPhotoPreviewToCover(albumId: string, photoId: string) {
  const callable = httpsCallable(functions, "copyPhotoPreviewToCover");
  return callable({ albumId, photoId });
}

export function isOwnerUser(user: GalleryUser | null | undefined) {
  return user?.role === "owner";
}

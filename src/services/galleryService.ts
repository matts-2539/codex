import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  increment,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from "firebase/firestore";
import { db } from "../config/firebase";
import { DEFAULT_HOME_CONTENT } from "../constants";
import type { Album, Category, GalleryUser, HomeContent, HomepageCycleImage, PasscodeSummary, Photo } from "../types";
import { slugify } from "../utils/format";

function mapDoc<T extends { id: string }>(snapshot: QueryDocumentSnapshot<DocumentData>) {
  return { id: snapshot.id, ...snapshot.data() } as T;
}

export function listenAlbums(callback: (albums: Album[]) => void, onError?: (error: Error) => void): Unsubscribe {
  return onSnapshot(
    query(collection(db, "albums"), orderBy("createdAt", "desc")),
    (snapshot) => callback(snapshot.docs.map((item) => mapDoc<Album>(item))),
    onError,
  );
}

export function listenVisibleCategories(
  callback: (categories: Category[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, "categories"), where("visibleInDropdown", "==", true), orderBy("name", "asc")),
    (snapshot) => callback(snapshot.docs.map((item) => mapDoc<Category>(item))),
    onError,
  );
}

export function listenAllCategories(callback: (categories: Category[]) => void, onError?: (error: Error) => void) {
  return onSnapshot(
    query(collection(db, "categories"), orderBy("name", "asc")),
    (snapshot) => callback(snapshot.docs.map((item) => mapDoc<Category>(item))),
    onError,
  );
}

export function listenHomepageCycleImages(
  callback: (images: HomepageCycleImage[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, "homepageCycleImages"), where("active", "==", true)),
    (snapshot) =>
      callback(
        snapshot.docs
          .map((item) => mapDoc<HomepageCycleImage>(item))
          .sort((left, right) => Number(left.order || 0) - Number(right.order || 0)),
      ),
    onError,
  );
}

export function listenAllHomepageCycleImages(
  callback: (images: HomepageCycleImage[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, "homepageCycleImages"), orderBy("order", "asc")),
    (snapshot) => callback(snapshot.docs.map((item) => mapDoc<HomepageCycleImage>(item))),
    onError,
  );
}

export function listenHomeContent(
  callback: (content: HomeContent) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, "siteContent", "home"),
    (snapshot) => {
      const saved = snapshot.exists() ? snapshot.data() : {};
      callback({ ...DEFAULT_HOME_CONTENT, ...saved } as HomeContent);
    },
    onError,
  );
}

export async function updateHomeContent(content: HomeContent) {
  await setDoc(
    doc(db, "siteContent", "home"),
    {
      ...content,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );
}

export async function getAlbum(albumId: string) {
  const snapshot = await getDoc(doc(db, "albums", albumId));
  return snapshot.exists() ? ({ id: snapshot.id, ...snapshot.data() } as Album) : null;
}

export function listenAlbumPhotos(
  albumId: string,
  callback: (photos: Photo[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, "albums", albumId, "photos"), orderBy("createdAt", "asc")),
    (snapshot) => callback(snapshot.docs.map((item) => mapDoc<Photo>(item))),
    onError,
  );
}

export function listenAlbumPasscodes(
  albumId: string,
  callback: (passcodes: PasscodeSummary[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, "albums", albumId, "passcodes"), orderBy("createdAt", "desc")),
    (snapshot) => callback(snapshot.docs.map((item) => mapDoc<PasscodeSummary>(item))),
    onError,
  );
}

export function listenUsers(callback: (users: GalleryUser[]) => void, onError?: (error: Error) => void): Unsubscribe {
  return onSnapshot(
    query(collection(db, "users"), orderBy("email", "asc")),
    (snapshot) => callback(snapshot.docs.map((item) => mapDoc<GalleryUser>(item))),
    onError,
  );
}

export async function createCategory(input: Pick<Category, "name" | "visibleInDropdown">) {
  await addDoc(collection(db, "categories"), {
    name: input.name.trim(),
    slug: slugify(input.name),
    visibleInDropdown: input.visibleInDropdown,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function updateCategory(categoryId: string, input: Pick<Category, "name" | "visibleInDropdown">) {
  await updateDoc(doc(db, "categories", categoryId), {
    name: input.name.trim(),
    slug: slugify(input.name),
    visibleInDropdown: input.visibleInDropdown,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteCategory(categoryId: string) {
  await deleteDoc(doc(db, "categories", categoryId));
}

export async function upsertAlbum(albumId: string | null, input: Omit<Album, "id" | "createdAt" | "updatedAt" | "photoCount">) {
  const payload = {
    ...input,
    title: input.title.trim(),
    slug: input.slug || slugify(input.title),
    description: input.description.trim(),
    photoCount: albumId ? undefined : 0,
    updatedAt: serverTimestamp(),
  };

  if (albumId) {
    const { photoCount: _unused, ...updatePayload } = payload;
    await updateDoc(doc(db, "albums", albumId), updatePayload);
    return albumId;
  }

  const reference = await addDoc(collection(db, "albums"), {
    ...payload,
    photoCount: 0,
    createdAt: serverTimestamp(),
  });
  return reference.id;
}

export async function createPhotoDoc(albumId: string, photoId: string, photo: Omit<Photo, "id" | "createdAt">) {
  const batch = writeBatch(db);
  batch.set(doc(db, "albums", albumId, "photos", photoId), {
    ...photo,
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, "albums", albumId), {
    photoCount: increment(1),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function updateAlbumCover(albumId: string, coverImagePath: string, showCoverPublicly = true) {
  await updateDoc(doc(db, "albums", albumId), {
    coverImagePath,
    showCoverPublicly,
    updatedAt: serverTimestamp(),
  });
}

export async function deletePhotoDoc(albumId: string, photoId: string) {
  const batch = writeBatch(db);
  batch.delete(doc(db, "albums", albumId, "photos", photoId));
  batch.update(doc(db, "albums", albumId), {
    photoCount: increment(-1),
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function updatePhotoDownload(albumId: string, photoId: string, downloadEnabled: boolean) {
  await updateDoc(doc(db, "albums", albumId, "photos", photoId), {
    downloadEnabled,
  });
}

export async function upsertHomepageCycleImage(imageId: string, image: Omit<HomepageCycleImage, "id" | "createdAt">) {
  await setDoc(doc(db, "homepageCycleImages", imageId), {
    ...image,
    createdAt: serverTimestamp(),
  });
}

export async function updateHomepageCycleImage(imageId: string, input: Partial<Pick<HomepageCycleImage, "active" | "order">>) {
  await updateDoc(doc(db, "homepageCycleImages", imageId), input);
}

export async function deleteHomepageCycleImageDoc(imageId: string) {
  await deleteDoc(doc(db, "homepageCycleImages", imageId));
}

export function makeQueryConstraints(...items: Array<QueryConstraint | false | null | undefined>) {
  return items.filter(Boolean) as QueryConstraint[];
}

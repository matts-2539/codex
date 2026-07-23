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
import type {
  Album,
  Category,
  GalleryUser,
  HomeContent,
  HomepageCycleImage,
  HomepageFeatureImage,
  PasscodeSummary,
  Photo,
} from "../types";
import { slugify } from "../utils/format";

function mapDoc<T extends { id: string }>(snapshot: QueryDocumentSnapshot<DocumentData>) {
  return { id: snapshot.id, ...snapshot.data() } as T;
}

function normalizeTextSize(value: unknown, fallback: string, min: number, max: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return String(Math.min(max, Math.max(min, parsed)));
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
    query(collection(db, "categories"), where("visibleInDropdown", "==", true)),
    (snapshot) =>
      callback(
        snapshot.docs
          .map((item) => mapDoc<Category>(item))
          .sort((left, right) => left.name.localeCompare(right.name)),
      ),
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

export function listenHomepageFeatureImage(
  callback: (image: HomepageFeatureImage | null) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, "homepageFeatureImages", "primary"),
    (snapshot) => {
      callback(snapshot.exists() ? ({ id: snapshot.id, ...snapshot.data() } as HomepageFeatureImage) : null);
    },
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
      const content = { ...DEFAULT_HOME_CONTENT, ...saved } as HomeContent;
      if (
        content.siteName === "Cinematic Photo Gallery" ||
        content.siteName === "Cinematic Firebase Gallery" ||
        content.siteName === "Cinematic Firebase Photo Gallery" ||
        content.siteName === "Stock Photo Gallery"
      ) {
        content.siteName = "Matthew Stock";
      }
      if (
        content.heroTitle === "Quiet frames, live moments, full-resolution galleries." ||
        content.heroTitle === "Photo Portfolio" ||
        content.heroTitle.toLowerCase().includes("testing")
      ) {
        content.heroTitle = DEFAULT_HOME_CONTENT.heroTitle;
      }
      if (
        content.heroIntro.startsWith("Replace this intro") ||
        content.heroIntro.toLowerCase().includes("testing")
      ) {
        content.heroIntro = DEFAULT_HOME_CONTENT.heroIntro;
      }
      content.heroTitleSizeDesktop = normalizeTextSize(
        content.heroTitleSizeDesktop,
        DEFAULT_HOME_CONTENT.heroTitleSizeDesktop,
        3,
        8.5,
      );
      content.heroTitleSizeMobile = normalizeTextSize(
        content.heroTitleSizeMobile,
        DEFAULT_HOME_CONTENT.heroTitleSizeMobile,
        2,
        5.5,
      );
      content.aboutTitleSizeDesktop = normalizeTextSize(
        content.aboutTitleSizeDesktop,
        DEFAULT_HOME_CONTENT.aboutTitleSizeDesktop,
        1.8,
        5.5,
      );
      content.aboutTitleSizeMobile = normalizeTextSize(
        content.aboutTitleSizeMobile,
        DEFAULT_HOME_CONTENT.aboutTitleSizeMobile,
        1.6,
        4,
      );
      if (!saved.highlightsTitle && typeof saved.photoLogLabel === "string") {
        content.highlightsTitle = saved.photoLogLabel === "Photo Log" ? "Highlights" : saved.photoLogLabel;
      }
      if (!saved.highlightsIntro && typeof saved.photoLogCaption === "string") {
        content.highlightsIntro = saved.photoLogCaption.includes("rotating")
          ? "A closer look at the moments, movement, and details that shape my work as a photographer."
          : saved.photoLogCaption;
      }
      callback(content);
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

export async function upsertHomepageFeatureImage(image: Omit<HomepageFeatureImage, "id" | "createdAt" | "updatedAt">) {
  await setDoc(doc(db, "homepageFeatureImages", "primary"), {
    ...image,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteHomepageFeatureImageDoc() {
  await deleteDoc(doc(db, "homepageFeatureImages", "primary"));
}

export function makeQueryConstraints(...items: Array<QueryConstraint | false | null | undefined>) {
  return items.filter(Boolean) as QueryConstraint[];
}

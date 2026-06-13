import { useEffect, useState } from "react";
import { DEFAULT_HOME_CONTENT } from "../constants";
import { listenHomeContent } from "../services/galleryService";
import type { HomeContent } from "../types";

export function useHomeContent() {
  const [content, setContent] = useState<HomeContent>(DEFAULT_HOME_CONTENT);

  useEffect(() => {
    return listenHomeContent(setContent, (error) => {
      console.warn("Homepage content could not be loaded", error);
    });
  }, []);

  return content;
}

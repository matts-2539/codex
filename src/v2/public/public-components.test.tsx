import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router-dom";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { ArchiveDownloadSummary } from "./AlbumPage";
import { useQueryCodeCapture } from "./hooks";
import { PhotoViewer } from "./PhotoViewer";
import type {
  MediaProjection,
  PublicDownloadManifestEntry,
} from "./types";

function QueryCodeProbe() {
  const location = useLocation();
  const { capturedCode } = useQueryCodeCapture("album-1");
  return (
    <>
      <output aria-label="captured code">{capturedCode ?? ""}</output>
      <output aria-label="current search">{location.search}</output>
    </>
  );
}

const previewOnlyMedia: MediaProjection = {
  id: "photo-1",
  displayName: "Coastal evening",
  alt: "Waves catching the last light",
  width: 1600,
  height: 1067,
  size: 2_000_000,
  previewVariants: [
    {
      url: "https://example.test/preview.webp",
      width: 1200,
      height: 800,
      format: "webp",
      expiresAt: Date.now() + 60_000,
    },
  ],
  // A malformed adapter must not make this URL visible when the capability is false.
  originalUrl: "https://example.test/original.jpg",
  originalExpiresAt: Date.now() + 60_000,
  downloadUrl: "https://example.test/download.jpg",
  downloadExpiresAt: Date.now() + 60_000,
  capabilities: {
    viewMetadata: true,
    viewPreview: true,
    viewOriginal: false,
    downloadOriginal: false,
    manage: false,
  },
};

describe("query passcode capture", () => {
  it("keeps the code only in memory and replaces the visible URL", async () => {
    render(
      <MemoryRouter initialEntries={["/album/album-1?code=shared-secret&campaign=invite"]}>
        <QueryCodeProbe />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText("captured code")).toHaveTextContent("shared-secret");
      expect(screen.getByLabelText("current search")).toHaveTextContent("?campaign=invite");
    });
    expect(screen.getByLabelText("current search")).not.toHaveTextContent("shared-secret");
  });
});

describe("preview-only viewer", () => {
  it("never renders an original URL without the view-original capability", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(
      <PhotoViewer
        media={[previewOnlyMedia]}
        initialMediaId={previewOnlyMedia.id}
        onClose={onClose}
      />,
    );

    const image = screen.getByRole("img", { name: previewOnlyMedia.alt });
    expect(image).toHaveAttribute("src", "https://example.test/preview.webp");
    expect(image).not.toHaveAttribute("src", "https://example.test/original.jpg");
    expect(screen.getByText("Preview only")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /download original/i })).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");

    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("archive download summary", () => {
  it("reports included files and exact omission reasons accessibly", () => {
    const manifest: PublicDownloadManifestEntry[] = [
      {
        photoId: "photo-included",
        filename: "portrait.jpg",
        included: true,
      },
      {
        photoId: "photo-disabled",
        filename: "private-original.jpg",
        included: false,
        reason: "disabled",
      },
      {
        photoId: "photo-missing",
        included: false,
        reason: "not-found",
      },
    ];

    const rendered = render(<ArchiveDownloadSummary manifest={manifest} />);
    const summary = within(rendered.container);

    expect(
      summary.getByRole("heading", { name: "Archive contents" }),
    ).toBeInTheDocument();
    expect(summary.getByRole("status")).toHaveTextContent(
      "Partial download: 1 included and 2 omitted.",
    );
    expect(
      summary.getByText(/portrait\.jpg · Photo ID photo-included/),
    ).toBeInTheDocument();
    expect(
      summary.getByText(/private-original\.jpg · Photo ID photo-disabled/),
    ).toBeInTheDocument();
    expect(
      summary.getByText("Downloads are disabled for this photograph."),
    ).toBeInTheDocument();
    expect(summary.getByText("Photo ID photo-missing")).toBeInTheDocument();
    expect(
      summary.getByText("The photograph was not found."),
    ).toBeInTheDocument();
  });
});

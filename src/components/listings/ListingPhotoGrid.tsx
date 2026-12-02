"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { ImageSlider, type SliderImage } from "@/components/listings/ImageSlider";
import {
  LISTING_IMAGE_DISPLAY_QUALITY,
} from "@/lib/images/listing-images";

export interface GridImage {
  id: string;
  url: string;
  thumbUrl?: string;
  alt: string;
}

interface ListingPhotoGridProps {
  images: GridImage[];
}

function GridCell({
  image,
  className,
  priority,
  overlay,
  sizes,
  onClick,
}: {
  image: GridImage;
  className?: string;
  priority?: boolean;
  overlay?: string;
  sizes: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`listing-photo-grid__cell${className ? ` ${className}` : ""}`}
      onClick={onClick}
      aria-label={overlay ?? image.alt}
    >
      <Image
        src={image.url}
        alt={image.alt}
        fill
        priority={priority}
        quality={LISTING_IMAGE_DISPLAY_QUALITY}
        sizes={sizes}
        className="listing-photo-grid__img"
      />
      {overlay && <span className="listing-photo-grid__overlay">{overlay}</span>}
    </button>
  );
}

export function ListingPhotoGrid({ images }: ListingPhotoGridProps) {
  const t = useTranslations("listing");
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [startIndex, setStartIndex] = useState(0);

  const openLightbox = useCallback((index: number) => {
    setStartIndex(index);
    setLightboxOpen(true);
  }, []);

  const closeLightbox = useCallback(() => setLightboxOpen(false), []);

  useEffect(() => {
    if (!lightboxOpen) return;
    document.body.style.overflow = "hidden";
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") closeLightbox();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [lightboxOpen, closeLightbox]);

  if (images.length === 0) return null;

  const count = images.length;
  const thumbImages = images.slice(3, 8);
  const leftThumbs = thumbImages.slice(0, 3);
  const rightThumbs = thumbImages.slice(3, 5);
  const remainingCount = count - 8;

  const mobileBottomImages = images.slice(1, 4);
  const mobileRemainingCount = count > 4 ? count - 4 : 0;
  const mobileLastBottomIndex = mobileBottomImages.length - 1;

  const featuredClass =
    count === 1
      ? "listing-photo-grid__featured listing-photo-grid__featured--single"
      : count === 2
        ? "listing-photo-grid__featured listing-photo-grid__featured--double"
        : "listing-photo-grid__featured";

  const lastThumbGlobalIndex = 3 + thumbImages.length - 1;

  function asThumb(image: GridImage): GridImage {
    return image.thumbUrl ? { ...image, url: image.thumbUrl } : image;
  }

  function renderThumb(
    image: GridImage,
    globalIndex: number
  ) {
    const overlay =
      globalIndex === lastThumbGlobalIndex && remainingCount > 0
        ? t("morePhotos", { count: remainingCount })
        : undefined;

    return (
      <GridCell
        key={image.id}
        image={asThumb(image)}
        overlay={overlay}
        sizes="(max-width: 900px) 25vw, 14vw"
        onClick={() => openLightbox(globalIndex)}
      />
    );
  }

  const sliderImages: SliderImage[] = images.map((img) => ({
    id: img.id,
    url: img.url,
    alt: img.alt,
    thumbUrl: img.thumbUrl,
  }));

  return (
    <>
      <div className="listing-photo-grid listing-photo-grid--mobile">
        <GridCell
          image={images[0]}
          className="listing-photo-grid__mobile-hero"
          priority
          sizes="100vw"
          onClick={() => openLightbox(0)}
        />

        {mobileBottomImages.length > 0 && (
          <div className="listing-photo-grid__mobile-row">
            {mobileBottomImages.map((image, index) => {
              const globalIndex = index + 1;
              const isLastWithMore = index === mobileLastBottomIndex && mobileRemainingCount > 0;
              const overlay = isLastWithMore
                ? t("morePhotos", { count: mobileRemainingCount })
                : undefined;

              return (
                <GridCell
                  key={image.id}
                  image={asThumb(image)}
                  overlay={overlay}
                  sizes="33vw"
                  onClick={() => openLightbox(isLastWithMore ? 4 : globalIndex)}
                />
              );
            })}
          </div>
        )}
      </div>

      <div className="listing-photo-grid listing-photo-grid--desktop">
        <div className={featuredClass}>
          <GridCell
            image={images[0]}
            className="listing-photo-grid__cell--main"
            priority
            sizes="(max-width: 900px) 100vw, 66vw"
            onClick={() => openLightbox(0)}
          />
          {images[1] && (
            <GridCell
              image={images[1]}
              className="listing-photo-grid__cell--side-top"
              sizes="(max-width: 900px) 50vw, 22vw"
              onClick={() => openLightbox(1)}
            />
          )}
          {images[2] && (
            <GridCell
              image={images[2]}
              className="listing-photo-grid__cell--side-bottom"
              sizes="(max-width: 900px) 50vw, 22vw"
              onClick={() => openLightbox(2)}
            />
          )}
        </div>

        {thumbImages.length > 0 && (
          <div className="listing-photo-grid__thumbs">
            <div className="listing-photo-grid__thumbs-col listing-photo-grid__thumbs-col--main">
              {leftThumbs.map((image, i) => renderThumb(image, i + 3))}
            </div>

            {rightThumbs.length > 0 && (
              <div className="listing-photo-grid__thumbs-col listing-photo-grid__thumbs-col--side">
                {rightThumbs.map((image, i) => renderThumb(image, i + 6))}
              </div>
            )}
          </div>
        )}
      </div>

      {lightboxOpen && (
        <div
          className="photo-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={t("photoGallery")}
          onClick={closeLightbox}
        >
          <div
            className="photo-lightbox__panel"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="photo-lightbox__close"
              onClick={closeLightbox}
              aria-label={t("close")}
            >
              ×
            </button>
            <ImageSlider
              key={startIndex}
              images={sliderImages}
              initialIndex={startIndex}
              fit="contain"
              sizes="(max-width: 900px) 100vw, min(1320px, 90vw)"
              quality={LISTING_IMAGE_DISPLAY_QUALITY}
            />
          </div>
        </div>
      )}
    </>
  );
}

"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { LISTING_IMAGE_DISPLAY_QUALITY } from "@/lib/images/listing-images";

export interface SliderImage {
  id: string;
  url: string;
  alt: string;
  /**
   * Kiçik versiya (500px, ≤150 KB). Böyük şəkil yüklənənə qədər onun altında
   * göstərilir ki, keçid zamanı boş ekran görünməsin.
   */
  thumbUrl?: string;
}

/**
 * Qonşu şəkilləri qabaqcadan yükləyən brauzer önbelleyi.
 *
 * Slider eyni anda yalnız cari şəkli render edir; növbəti şəklin yüklənməsi
 * əvvəllər ancaq ona keçəndə başlayırdı — gecikmə də məhz buradan gəlirdi.
 * next.config-də images.unoptimized = true olduğu üçün <Image> elementinin
 * src-i elə orijinal URL-dir, yəni burada yüklənən fayl keçid zamanı
 * birbaşa brauzer keşindən götürülür.
 *
 * Yükləmələr NÖVBƏ İLƏ gedir, paralel yox. Ölçülüb: üç qonşu eyni anda
 * yüklənəndə zəif mobil internetdə bant genişliyini bölüşürdülər və ən
 * vacibi — növbəti şəkil — istifadəçi oxu basana qədər çatmırdı.
 *
 * Ölçü məhduddur: bir neçə elana baxan istifadəçidə yaddaş sonsuz böyüməsin.
 */
const PRELOAD_CACHE_LIMIT = 40;
const preloaded = new Map<string, Promise<void>>();

function preloadImage(url: string): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (url.startsWith("blob:") || url.startsWith("data:")) return Promise.resolve();

  const existing = preloaded.get(url);
  if (existing) return existing;

  const promise = new Promise<void>((resolve) => {
    const img = new window.Image();
    img.decoding = "async";
    // Xəta da "bitdi" sayılır — bir qırıq şəkil növbəni dayandırmasın
    img.onload = img.onerror = () => resolve();
    img.src = url;
  });
  preloaded.set(url, promise);

  if (preloaded.size > PRELOAD_CACHE_LIMIT) {
    const oldest = preloaded.keys().next().value;
    if (oldest) preloaded.delete(oldest);
  }
  return promise;
}

/**
 * Cari şəkildən sonra iki, əvvəl bir şəkil. Sıra vacibdir: istifadəçi
 * əksər hallarda irəli keçir.
 */
const PRELOAD_OFFSETS = [1, 2, -1];

interface ImageSliderProps {
  images: SliderImage[];
  priority?: boolean;
  fit?: "cover" | "contain";
  initialIndex?: number;
  sizes?: string;
  quality?: number;
  /** Lokal fayl önizləməsi üçün həmişə <img> istifadə et */
  preferNative?: boolean;
}

export function ImageSlider({
  images,
  priority = false,
  fit = "contain",
  initialIndex = 0,
  sizes = "(max-width: 900px) 100vw, 640px",
  quality = LISTING_IMAGE_DISPLAY_QUALITY,
  preferNative = false,
}: ImageSliderProps) {
  const t = useTranslations("listing");
  const [index, setIndex] = useState(initialIndex);
  const count = images.length;

  const goTo = useCallback(
    (next: number) => {
      if (count <= 1) return;
      setIndex(((next % count) + count) % count);
    },
    [count]
  );

  const goPrev = useCallback(() => goTo(index - 1), [goTo, index]);
  const goNext = useCallback(() => goTo(index + 1), [goTo, index]);

  useEffect(() => {
    if (index >= count && count > 0) setIndex(0);
  }, [count, index]);

  // Hər keçiddən sonra qonşu şəkillər fonda yüklənir — istifadəçi oxu
  // basanda növbəti şəkil artıq keşdə olur. Əvvəlcə CARİ şəklin bitməsi
  // gözlənilir: o hələ yüklənirsə, qonşular onun sürətini almasın (eyni
  // URL üçün brauzer tək sorğu edir, ikinci sorğu yaranmır). Lokal
  // önizləmələrdə (blob:) yükləməyə ehtiyac yoxdur.
  useEffect(() => {
    if (preferNative || count <= 1) return;
    let cancelled = false;

    const queue = [0, ...PRELOAD_OFFSETS].map(
      (offset) => images[(((index + offset) % count) + count) % count]?.url
    );

    (async () => {
      for (const url of queue) {
        if (cancelled) return;
        if (url) await preloadImage(url);
      }
    })();

    // Yeni şəkilə keçiləndə köhnə növbə dayanır — artıq başlamış yükləmə
    // isə yarımçıq qalmır, sadəcə növbəti addıma keçilmir
    return () => {
      cancelled = true;
    };
  }, [images, index, count, preferNative]);

  useEffect(() => {
    if (count <= 1) return;

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "ArrowLeft") goPrev();
      if (e.key === "ArrowRight") goNext();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [count, goPrev, goNext]);

  if (count === 0) return null;

  const current = images[index];
  const isBlob = current.url.startsWith("blob:");
  const useNativeImg = preferNative || isBlob || current.url.startsWith("data:");
  // Köhnə elanlarda thumb_url yoxdur və thumbUrl elə böyük şəklin özüdür —
  // onda eyni faylı iki dəfə göstərməyin mənası yoxdur.
  const placeholderUrl =
    !useNativeImg && current.thumbUrl && current.thumbUrl !== current.url
      ? current.thumbUrl
      : null;

  return (
    <div className={`image-slider${fit === "contain" ? " image-slider--contain" : ""}`}>
      <div className="image-slider__viewport">
        {/* Böyük şəkil yüklənənə qədər onun yerində kiçik versiya görünür.
            Böyük şəkil eyni ölçüdə üstə çəkilir və hazır olan kimi onu tam
            örtür — ayrıca state lazım deyil. Kiçik versiya əksər hallarda
            səhifədəki şəbəkədən artıq keşdədir. */}
        {placeholderUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`${current.id}-placeholder`}
            src={placeholderUrl}
            alt=""
            aria-hidden="true"
            className="image-slider__img image-slider__img--placeholder"
          />
        )}

        {useNativeImg ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={current.id}
            src={current.url}
            alt={current.alt}
            className="image-slider__img image-slider__img--native"
          />
        ) : (
          <Image
            key={current.id}
            src={current.url}
            alt={current.alt}
            fill
            priority={priority && index === 0}
            // Slider həmişə görünən tək şəkli göstərir — next/image-in
            // default "lazy" rejimi burada yalnız əlavə gecikmə yaradırdı
            loading={priority && index === 0 ? undefined : "eager"}
            fetchPriority="high"
            quality={quality}
            sizes={sizes}
            className="image-slider__img"
          />
        )}

        {count > 1 && (
          <>
            <button
              type="button"
              className="image-slider__arrow image-slider__arrow--prev"
              onClick={goPrev}
              aria-label={t("previousPhoto")}
            >
              ‹
            </button>
            <button
              type="button"
              className="image-slider__arrow image-slider__arrow--next"
              onClick={goNext}
              aria-label={t("nextPhoto")}
            >
              ›
            </button>
            <span className="image-slider__counter">
              {index + 1} / {count}
            </span>
          </>
        )}
      </div>

      {count > 1 && (
        <div className="image-slider__dots">
          {images.map((img, i) => (
            <button
              key={img.id}
              type="button"
              className={`image-slider__dot${i === index ? " image-slider__dot--active" : ""}`}
              onClick={() => setIndex(i)}
              aria-label={t("photoNumber", { number: i + 1 })}
            />
          ))}
        </div>
      )}
    </div>
  );
}

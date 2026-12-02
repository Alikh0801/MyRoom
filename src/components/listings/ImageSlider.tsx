"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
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

/*
 * Barmaqla sürüşdürmə (swipe). Pointer Events ilə yazılıb, ona görə həm
 * toxunma, həm də siçanla sürükləmə işləyir.
 *
 * Şəkil barmağın ardınca gedir; buraxanda kifayət qədər uzağa və ya sürətlə
 * çəkilibsə növbəti/əvvəlki foto açılır, yoxsa yerinə qayıdır. Yerdəyişmə
 * React state-i ilə yox, viewport-dakı CSS dəyişəni (--swipe-x) ilə edilir:
 * barmaq hər piksel hərəkət edəndə komponentin yenidən render olunmasına
 * ehtiyac yoxdur.
 */
interface SwipeGesture {
  pointerId: number;
  startX: number;
  startY: number;
  /** İlk bir neçə pikseldən sonra bəlli olur; "y" olsa jest buraxılır */
  axis: "x" | "y" | null;
  dx: number;
  lastX: number;
  lastTime: number;
  /** px/ms — qısa, sürətli "flick"i tanımaq üçün */
  velocity: number;
}

/** Barmaq bu qədər hərəkət edənə qədər istiqamət müəyyən edilmir */
const SWIPE_AXIS_LOCK_PX = 8;
/** Keçid üçün minimum məsafə: 40px və ya viewport eninin 15%-i */
const SWIPE_MIN_DISTANCE_PX = 40;
const SWIPE_DISTANCE_RATIO = 0.15;
/** Qısa, amma sürətli çəkiş də keçid sayılır */
const SWIPE_FLICK_MIN_PX = 20;
const SWIPE_FLICK_VELOCITY = 0.4;

type SlideDirection = "next" | "prev";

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
  /** Yeni şəklin hansı tərəfdən daxil olduğu — giriş animasiyası üçün */
  const [enterFrom, setEnterFrom] = useState<SlideDirection | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<SwipeGesture | null>(null);
  const count = images.length;

  const goTo = useCallback(
    (next: number, direction: SlideDirection | null = null) => {
      if (count <= 1) return;
      setEnterFrom(direction);
      setIndex(((next % count) + count) % count);
    },
    [count]
  );

  const goPrev = useCallback(() => goTo(index - 1, "prev"), [goTo, index]);
  const goNext = useCallback(() => goTo(index + 1, "next"), [goTo, index]);

  /**
   * Şəkilləri barmağın ardınca sürüşdürür. settle = true olanda yerinə
   * animasiya ilə qayıdır.
   */
  function setSwipeOffset(dx: number, settle: boolean) {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const width = viewport.clientWidth || 1;
    viewport.classList.toggle("image-slider__viewport--settling", settle);
    viewport.classList.toggle("image-slider__viewport--dragging", !settle && dx !== 0);
    viewport.style.setProperty("--swipe-x", `${dx}px`);
    // Çəkdikcə bir az solur — keçidin baş verəcəyini hiss etdirir
    viewport.style.setProperty(
      "--swipe-opacity",
      String(1 - Math.min(Math.abs(dx) / width, 1) * 0.4)
    );
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (count <= 1) return;
    // İkinci barmaq (iki barmaqla böyütmə) — sürüşdürməni dayandırırıq
    if (gestureRef.current) {
      gestureRef.current = null;
      setSwipeOffset(0, true);
      return;
    }
    if (e.pointerType === "mouse" && e.button !== 0) return;
    // Oxlar adi düymə kimi qalsın — onlardan başlayan hərəkət swipe deyil
    if ((e.target as HTMLElement).closest("button")) return;

    gestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      axis: null,
      dx: 0,
      lastX: e.clientX,
      lastTime: e.timeStamp,
      velocity: 0,
    };
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const gesture = gestureRef.current;
    if (!gesture || e.pointerId !== gesture.pointerId) return;

    const dx = e.clientX - gesture.startX;
    const dy = e.clientY - gesture.startY;

    if (!gesture.axis) {
      if (Math.abs(dx) < SWIPE_AXIS_LOCK_PX && Math.abs(dy) < SWIPE_AXIS_LOCK_PX) {
        return;
      }
      gesture.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      // Şaquli hərəkət sürüşdürmə deyil — səhifə/brauzer özü idarə etsin
      if (gesture.axis === "y") {
        gestureRef.current = null;
        return;
      }
      // Barmaq şəkildən kənara çıxsa da hərəkət bizdə qalsın; siçanla
      // sürükləyib fonun üstündə buraxanda lightbox təsadüfən bağlanmasın
      e.currentTarget.setPointerCapture(e.pointerId);
    }

    const elapsed = e.timeStamp - gesture.lastTime;
    if (elapsed > 0) gesture.velocity = (e.clientX - gesture.lastX) / elapsed;
    gesture.lastX = e.clientX;
    gesture.lastTime = e.timeStamp;
    gesture.dx = dx;
    setSwipeOffset(dx, false);
  }

  function finishSwipe(e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) {
    const gesture = gestureRef.current;
    if (!gesture || e.pointerId !== gesture.pointerId) return;
    gestureRef.current = null;
    if (gesture.axis !== "x") return;

    const width = viewportRef.current?.clientWidth ?? 0;
    const distance = Math.abs(gesture.dx);
    const farEnough = distance > Math.max(SWIPE_MIN_DISTANCE_PX, width * SWIPE_DISTANCE_RATIO);
    const flicked =
      distance > SWIPE_FLICK_MIN_PX &&
      Math.abs(gesture.velocity) > SWIPE_FLICK_VELOCITY &&
      Math.sign(gesture.velocity) === Math.sign(gesture.dx);

    if (!cancelled && (farEnough || flicked)) {
      // Yeni şəkil öz giriş animasiyası ilə gəlir, köhnənin yerdəyişməsi
      // sıfırlanır
      setSwipeOffset(0, false);
      if (gesture.dx < 0) goNext();
      else goPrev();
    } else {
      setSwipeOffset(0, true);
    }
  }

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
  const enterClass = enterFrom ? ` image-slider__img--enter-${enterFrom}` : "";

  return (
    <div className={`image-slider${fit === "contain" ? " image-slider--contain" : ""}`}>
      <div
        ref={viewportRef}
        className="image-slider__viewport"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishSwipe(e, false)}
        onPointerCancel={(e) => finishSwipe(e, true)}
      >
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
            draggable={false}
            className={`image-slider__img image-slider__img--placeholder${enterClass}`}
          />
        )}

        {useNativeImg ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={current.id}
            src={current.url}
            alt={current.alt}
            draggable={false}
            className={`image-slider__img image-slider__img--native${enterClass}`}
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
            draggable={false}
            className={`image-slider__img${enterClass}`}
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
              onClick={() =>
                goTo(i, i > index ? "next" : i < index ? "prev" : null)
              }
              aria-label={t("photoNumber", { number: i + 1 })}
            />
          ))}
        </div>
      )}
    </div>
  );
}

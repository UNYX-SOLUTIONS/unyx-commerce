import type { MediaAssetDto, ThemeDto } from "@unyx-commerce/shared-types";
import type { HeroBlock } from "@unyx-commerce/shared-types";
import {
  heroBackgroundStyle,
  heroButtonStyle,
  heroImagePosition,
  isLightHexColor,
  pickHeroImage,
  resolveCtaHref,
} from "@/modules/cms/utils/hero";

export type PreviewDevice = "desktop" | "tablet" | "mobile";

export interface HeroPreviewProps {
  block: HeroBlock;
  theme: ThemeDto;
  assets: Record<string, MediaAssetDto>;
  device: PreviewDevice;
}

const DEVICE_WIDTH: Record<PreviewDevice, string> = {
  desktop: "100%",
  tablet: "768px",
  mobile: "390px",
};

const DEVICE_MIN_HEIGHT: Record<PreviewDevice, number> = {
  desktop: 520,
  tablet: 480,
  mobile: 560,
};

const DEVICE_HEADLINE_SIZE: Record<PreviewDevice, number> = {
  desktop: 56,
  tablet: 46,
  mobile: 36,
};

export default function HeroPreview({ block, theme, assets, device }: HeroPreviewProps) {
  const { props } = block;
  const image = pickHeroImage(props, assets, device === "mobile");
  const lightBackground = isLightHexColor(props.backgroundColor);
  const textColor = lightBackground ? "#1f2937" : "#ffffff";
  const mutedTextColor = lightBackground ? "#374151" : "rgba(255,255,255,0.86)";
  const href = resolveCtaHref(props.cta.target);
  const ctaVisible = Boolean(props.cta.label.trim());
  const buttonStyle = heroButtonStyle(theme);
  const paddingY = Math.max(28, Math.round(theme.sectionSpacingPx * 0.8));
  const paddingX = device === "mobile" ? 24 : 56;

  return (
    <div
      className="relative mx-auto w-full overflow-hidden transition-all duration-200"
      style={{
        maxWidth: DEVICE_WIDTH[device],
        minHeight: DEVICE_MIN_HEIGHT[device],
        borderRadius: `${theme.borderRadiusPx}px`,
        ...heroBackgroundStyle(props),
        color: textColor,
        fontFamily: `"${theme.bodyFont}", sans-serif`,
        padding: `${paddingY}px ${paddingX}px`,
        display: "flex",
        alignItems: "center",
      }}
    >
      {image && (
        <img
          src={image.url}
          alt={image.altText || ""}
          className="pointer-events-none absolute inset-0 h-full w-full"
          style={{
            objectFit: props.imageFit,
            objectPosition: heroImagePosition(props),
          }}
        />
      )}

      {image && (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundColor: props.backgroundColor,
            backgroundImage: props.gradient.enabled
              ? `linear-gradient(${props.gradient.angle}deg, ${props.gradient.from}, ${props.gradient.to})`
              : undefined,
            opacity: props.gradient.enabled ? 0.6 : 0.4,
          }}
        />
      )}

      <div className="relative z-10 w-full max-w-2xl">
        <h1
          className="font-bold tracking-tight"
          style={{
            fontFamily: `"${theme.headingFont}", serif`,
            fontSize: DEVICE_HEADLINE_SIZE[device],
            lineHeight: 1.05,
            color: textColor,
          }}
        >
          {props.headline}
        </h1>

        {props.description && (
          <p
            className="mt-4 max-w-xl text-base leading-relaxed sm:text-lg"
            style={{ color: mutedTextColor }}
          >
            {props.description}
          </p>
        )}

        {ctaVisible && (
          <div className="mt-7">
            <a
              href={href ?? undefined}
              onClick={(event) => event.preventDefault()}
              className="inline-flex items-center justify-center px-6 py-3.5 text-sm font-semibold transition-opacity hover:opacity-90"
              style={buttonStyle}
            >
              {props.cta.label}
            </a>
          </div>
        )}
      </div>
    </div>
  );
}

import { ChevronRight, Eye, EyeOff } from "lucide-react";
import type { HeroBlock, HeroCtaTarget, HeroProps, MediaAssetDto } from "@unyx-commerce/shared-types";
import InputField from "@/components/common/InputField";
import MediaImagePicker from "@/modules/cms/components/MediaImagePicker";
import ColorField from "@/modules/cms/components/ColorField";

const inputClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900";

const labelClass = "block text-sm font-semibold text-slate-900 dark:text-slate-100";

export interface HeroInspectorProps {
  block: HeroBlock;
  media: MediaAssetDto[];
  onChange: (nextBlock: HeroBlock) => void;
  onUploadImage: (file: File) => Promise<string | null | void>;
  uploading: boolean;
  onCollapse?: () => void;
}

export default function HeroInspector({
  block,
  media,
  onChange,
  onUploadImage,
  uploading,
  onCollapse,
}: HeroInspectorProps) {
  const { props } = block;

  const patchProps = (patch: Partial<HeroProps>) => {
    onChange({ ...block, props: { ...props, ...patch } });
  };

  const patchTarget = (target: HeroCtaTarget) => {
    patchProps({ cta: { ...props.cta, target } });
  };

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
            Propiedades de la sección
          </h2>
          <div className="flex items-center gap-1">
            <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-700 dark:bg-blue-500/10 dark:text-blue-400">
              Hero · esquema v{block.schemaVersion}
            </span>
            {onCollapse && (
              <button
                type="button"
                onClick={onCollapse}
                aria-label="Contraer panel de propiedades"
                title="Contraer panel de propiedades"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Sección <span className="font-mono">{block.id}</span>
        </p>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950">
        <div>
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Visibilidad</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {block.visible ? "Visible en la página publicada" : "Oculta en la página publicada"}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={block.visible}
          aria-label="Mostrar u ocultar sección"
          onClick={() => onChange({ ...block, visible: !block.visible })}
          className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${
            block.visible
              ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-400"
              : "border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
          }`}
        >
          {block.visible ? (
            <Eye className="h-4 w-4" aria-hidden="true" />
          ) : (
            <EyeOff className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      <InputField
        label="Título"
        value={props.headline}
        onChange={(event) => patchProps({ headline: event.target.value })}
      />

      <div className="space-y-2">
        <label className={labelClass} htmlFor="hero-description">
          Descripción
        </label>
        <textarea
          id="hero-description"
          rows={3}
          value={props.description}
          onChange={(event) => patchProps({ description: event.target.value })}
          className={inputClass}
        />
      </div>

      <MediaImagePicker
        label="Imagen principal"
        value={props.desktopImageId}
        media={media}
        onChange={(id) => patchProps({ desktopImageId: id })}
        onUpload={onUploadImage}
        uploading={uploading}
      />

      <MediaImagePicker
        label="Imagen para móvil"
        value={props.mobileImageId}
        media={media}
        onChange={(id) => patchProps({ mobileImageId: id })}
        onUpload={onUploadImage}
        uploading={uploading}
        helperText="Opcional. Si no se define, en móvil se utiliza la imagen principal."
      />

      <div className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Posición y encuadre
        </p>

        <div>
          <div className="mb-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Posición horizontal</span>
            <span className="font-semibold">{Math.round(props.focalPoint.x * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(props.focalPoint.x * 100)}
            onChange={(event) =>
              patchProps({
                focalPoint: { ...props.focalPoint, x: Number(event.target.value) / 100 },
              })
            }
            className="w-full accent-blue-500"
          />
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Posición vertical</span>
            <span className="font-semibold">{Math.round(props.focalPoint.y * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(props.focalPoint.y * 100)}
            onChange={(event) =>
              patchProps({
                focalPoint: { ...props.focalPoint, y: Number(event.target.value) / 100 },
              })
            }
            className="w-full accent-blue-500"
          />
        </div>

        <div className="space-y-2">
          <label className={labelClass} htmlFor="hero-image-fit">
            Encuadre de imagen
          </label>
          <select
            id="hero-image-fit"
            value={props.imageFit}
            onChange={(event) =>
              patchProps({ imageFit: event.target.value as HeroProps["imageFit"] })
            }
            className={inputClass}
          >
            <option value="cover">Cubrir (recorta manteniendo proporción)</option>
            <option value="contain">Contener (muestra la imagen completa)</option>
          </select>
        </div>

        <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400">
          <input
            type="checkbox"
            checked={props.decorativeStar}
            onChange={(event) => patchProps({ decorativeStar: event.target.checked })}
            className="h-4 w-4 accent-blue-500"
          />
          Mostrar estrella decorativa sobre el título
        </label>
      </div>

      <div className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Botón (CTA)</p>

        <InputField
          label="Texto del botón"
          value={props.cta.label}
          onChange={(event) => patchProps({ cta: { ...props.cta, label: event.target.value } })}
        />

        <div className="space-y-2">
          <label className={labelClass} htmlFor="hero-cta-target-type">
            Destino del botón
          </label>
          <select
            id="hero-cta-target-type"
            value={props.cta.target.type}
            onChange={(event) => {
              const type = event.target.value as HeroCtaTarget["type"];
              if (type === "none") patchTarget({ type: "none" });
              else if (type === "section") patchTarget({ type: "section", sectionKey: "asesorias" });
              else if (type === "page") patchTarget({ type: "page", slug: "" });
              else patchTarget({ type: "external", url: "https://" });
            }}
            className={inputClass}
          >
            <option value="none">Sin destino</option>
            <option value="section">Sección de la página (ancla)</option>
            <option value="page">Página del sitio</option>
            <option value="external">URL externa (HTTPS)</option>
          </select>
        </div>

        {props.cta.target.type === "section" && (
          <InputField
            label="Clave de sección"
            value={props.cta.target.sectionKey}
            placeholder="asesorias"
            onChange={(event) =>
              patchTarget({ type: "section", sectionKey: event.target.value })
            }
          />
        )}

        {props.cta.target.type === "page" && (
          <InputField
            label="Slug de la página destino"
            value={props.cta.target.slug}
            placeholder="contacto"
            onChange={(event) => patchTarget({ type: "page", slug: event.target.value })}
          />
        )}

        {props.cta.target.type === "external" && (
          <InputField
            label="URL externa"
            value={props.cta.target.url}
            placeholder="https://ejemplo.com"
            onChange={(event) => patchTarget({ type: "external", url: event.target.value })}
          />
        )}
      </div>

      <div className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Fondo y degradado
        </p>

        <ColorField
          label="Color de fondo"
          value={props.backgroundColor}
          onChange={(value) => patchProps({ backgroundColor: value })}
        />

        <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400">
          <input
            type="checkbox"
            checked={props.gradient.enabled}
            onChange={(event) =>
              patchProps({ gradient: { ...props.gradient, enabled: event.target.checked } })
            }
            className="h-4 w-4 accent-blue-500"
          />
          Usar degradado
        </label>

        {props.gradient.enabled && (
          <div className="space-y-3">
            <ColorField
              label="Degradado: color inicial"
              value={props.gradient.from}
              onChange={(value) => patchProps({ gradient: { ...props.gradient, from: value } })}
            />
            <ColorField
              label="Degradado: color final"
              value={props.gradient.to}
              onChange={(value) => patchProps({ gradient: { ...props.gradient, to: value } })}
            />
            <div>
              <div className="mb-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Ángulo</span>
                <span className="font-semibold">{props.gradient.angle}°</span>
              </div>
              <input
                type="range"
                min={0}
                max={360}
                value={props.gradient.angle}
                onChange={(event) =>
                  patchProps({
                    gradient: { ...props.gradient, angle: Number(event.target.value) },
                  })
                }
                className="w-full accent-blue-500"
              />
            </div>
          </div>
        )}
      </div>

      <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
        Los valores se validan en el servidor. Este editor no permite HTML, CSS ni
        JavaScript arbitrario; solo propiedades configuradas del componente Hero.
      </p>
    </div>
  );
}


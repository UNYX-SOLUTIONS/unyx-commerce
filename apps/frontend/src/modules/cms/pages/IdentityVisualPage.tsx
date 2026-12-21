import { useCallback, useEffect, useMemo, useState } from "react";
import { Palette, RefreshCw, Save, Type } from "lucide-react";
import type { MediaAssetDto, ThemeDto } from "@unyx-commerce/shared-types";
import { allowedButtonStyles, allowedThemeFonts } from "@unyx-commerce/shared-schemas";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import InfoBadge from "@/components/common/InfoBadge";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import ActionButton from "@/components/common/ActionButton";
import { useToast } from "@/hooks/useToast";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import CmsNoSite from "@/modules/cms/components/CmsNoSite";
import ColorField from "@/modules/cms/components/ColorField";
import MediaImagePicker from "@/modules/cms/components/MediaImagePicker";
import { getTheme, listMedia, publishTheme, updateTheme, uploadMedia } from "@/modules/cms/services/cmsService";
import { getApiErrorMessage } from "@/utils/apiError";

const inputClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900";

const labelClass = "block text-sm font-semibold text-slate-900 dark:text-slate-100";

interface ThemeFormState {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
  textColor: string;
  mutedTextColor: string;
  headingFont: string;
  bodyFont: string;
  buttonStyle: "solid" | "outline" | "pill";
  borderRadiusPx: number;
  sectionSpacingPx: number;
  logoMediaId: string | null;
  faviconMediaId: string | null;
}

function formFromTheme(theme: ThemeDto): ThemeFormState {
  return {
    primaryColor: theme.primaryColor,
    secondaryColor: theme.secondaryColor,
    accentColor: theme.accentColor,
    backgroundColor: theme.backgroundColor,
    textColor: theme.textColor,
    mutedTextColor: theme.mutedTextColor,
    headingFont: theme.headingFont,
    bodyFont: theme.bodyFont,
    buttonStyle: theme.buttonStyle,
    borderRadiusPx: theme.borderRadiusPx,
    sectionSpacingPx: theme.sectionSpacingPx,
    logoMediaId: theme.logoMediaId,
    faviconMediaId: theme.faviconMediaId,
  };
}

const BUTTON_STYLE_LABELS: Record<"solid" | "outline" | "pill", string> = {
  solid: "Sólido",
  outline: "Contorno",
  pill: "Píldora",
};

export default function IdentityVisualPage() {
  const { tenantId, siteId, site, ready } = useCmsSite();
  const { showSuccess, showError } = useToast();
  const scope = useMemo(() => ({ tenantId, siteId }), [tenantId, siteId]);

  const [theme, setTheme] = useState<ThemeDto | null>(null);
  const [form, setForm] = useState<ThemeFormState | null>(null);
  const [media, setMedia] = useState<MediaAssetDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      setLoading(true);
      setError("");
      const [themeData, mediaList] = await Promise.all([
        getTheme(scope),
        listMedia(scope, { kind: "IMAGE" }),
      ]);
      setTheme(themeData);
      setForm(formFromTheme(themeData));
      setMedia(mediaList);
      setDirty(false);
    } catch (loadError) {
      setError(getApiErrorMessage(loadError, "No fue posible cargar la identidad visual."));
    } finally {
      setLoading(false);
    }
  }, [ready, scope]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!ready) {
    return <CmsNoSite title="Identidad visual" />;
  }

  if (loading || !form) {
    return (
      <div className="w-full space-y-6">
        <PageHeader
          title="Identidad visual"
          subtitle={`Logotipo, colores y estilos del sitio ${site?.name ?? ""}`}
        />
        {error ? (
          <InfoBadge variant="error">{error}</InfoBadge>
        ) : (
          <div className="flex justify-center py-12">
            <LoadingSpinner size="md" />
          </div>
        )}
      </div>
    );
  }

  const patch = (partial: Partial<ThemeFormState>) => {
    setForm((current) => (current ? { ...current, ...partial } : current));
    setDirty(true);
  };

  const handleUploadImage = async (
    field: "logoMediaId" | "faviconMediaId",
    file: File
  ): Promise<string | null> => {
    try {
      setUploading(true);
      const asset = await uploadMedia(scope, file, field === "logoMediaId" ? "Logotipo" : "Favicon");
      setMedia((current) => [asset, ...current]);
      patch({ [field]: asset.id } as Partial<ThemeFormState>);
      showSuccess("Imagen subida y seleccionada.");
      return asset.id;
    } catch (uploadError) {
      showError(getApiErrorMessage(uploadError, "No fue posible subir la imagen."));
      return null;
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      const updated = await updateTheme(scope, {
        ...form,
        headingFont: form.headingFont as (typeof allowedThemeFonts)[number],
        bodyFont: form.bodyFont as (typeof allowedThemeFonts)[number],
        buttonStyle: form.buttonStyle,
      });
      setTheme(updated);
      setForm(formFromTheme(updated));
      setDirty(false);
      showSuccess(`Identidad visual guardada (revisión ${updated.revision}).`);
    } catch (saveError) {
      showError(getApiErrorMessage(saveError, "No fue posible guardar la identidad visual."));
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    try {
      setPublishing(true);
      const published = await publishTheme(scope, {
        ...form,
        headingFont: form.headingFont as (typeof allowedThemeFonts)[number],
        bodyFont: form.bodyFont as (typeof allowedThemeFonts)[number],
      });
      setTheme(published);
      setForm(formFromTheme(published));
      setDirty(false);
      showSuccess("Identidad visual publicada correctamente.");
    } catch (publishError) {
      showError(getApiErrorMessage(publishError, "No fue posible publicar la identidad visual."));
    } finally {
      setPublishing(false);
    }
  };

  const logoAsset = form.logoMediaId ? media.find((asset) => asset.id === form.logoMediaId) ?? theme?.logo : null;
  const buttonRadius =
    form.buttonStyle === "pill" ? "9999px" : `${form.borderRadiusPx}px`;

  return (
    <div className="w-full space-y-6">
      <PageHeader
        title="Identidad visual"
        subtitle={`Logotipo, colores, tipografías y estilos del sitio ${site?.name ?? ""}`}
        action={
          <div className="flex items-center gap-2">
            <ActionButton
              variant="secondary"
              size="sm"
              onClick={() => void load()}
              disabled={loading || saving}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
              Recargar
            </ActionButton>
            <ActionButton
              size="sm"
              onClick={() => void handleSave()}
              disabled={saving || !dirty}
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              {saving ? "Guardando borrador…" : "Guardar borrador"}
            </ActionButton>
            <ActionButton size="sm" variant="success" onClick={() => void handlePublish()} disabled={publishing || saving}>
              {publishing ? "Publicando cambios…" : "Publicar"}
            </ActionButton>
          </div>
        }
      />

      <InfoBadge variant="info">
        Solo se permiten valores del sistema de diseño: colores hexadecimales,
        tipografías aprobadas y rangos acotados de bordes y espaciado. Revisión
        actual: {theme?.revision ?? 1}.
      </InfoBadge>

      <Card hover={false} className="p-5 sm:p-6">
        <h2 className="mb-4 font-display text-base font-bold text-slate-900 dark:text-slate-100">
          Vista previa de la identidad
        </h2>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div
            className="rounded-xl border border-slate-200 p-6 dark:border-slate-800"
            style={{ backgroundColor: form.secondaryColor, color: form.primaryColor }}
          >
            <div className="flex items-center gap-3">
              {logoAsset ? (
                <img
                  src={logoAsset.url}
                  alt={logoAsset.altText || "Logotipo"}
                  className="h-12 max-w-[180px] object-contain"
                />
              ) : (
                <span
                  className="inline-flex h-10 items-center rounded-lg px-3 text-sm font-bold"
                  style={{
                    backgroundColor: form.primaryColor,
                    color: form.secondaryColor,
                    borderRadius: `${form.borderRadiusPx}px`,
                  }}
                >
                  {site?.name || "Sitio"}
                </span>
              )}
            </div>
            <h3
              className="mt-4 text-3xl font-bold"
              style={{ fontFamily: `"${form.headingFont}", serif` }}
            >
              Título de ejemplo
            </h3>
            <p
              className="mt-2 max-w-lg text-sm leading-relaxed"
              style={{ fontFamily: `"${form.bodyFont}", sans-serif` }}
            >
              Texto de ejemplo con la tipografía del cuerpo configurada para el sitio.
            </p>
            <div className="mt-5">
              <span
                className="inline-flex items-center px-5 py-2.5 text-sm font-semibold"
                style={{
                  borderRadius: buttonRadius,
                  backgroundColor: form.buttonStyle === "outline" ? "transparent" : form.primaryColor,
                  color: form.buttonStyle === "outline" ? form.primaryColor : "#ffffff",
                  border: `1px solid ${form.primaryColor}`,
                }}
              >
                Botón de ejemplo
              </span>
            </div>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: "Primario", color: form.primaryColor },
                { label: "Secundario", color: form.secondaryColor },
                { label: "Acento", color: form.accentColor },
                { label: "Fondo", color: form.backgroundColor },
                { label: "Texto", color: form.textColor },
              ].map((item) => (
                <div key={item.label} className="space-y-1">
                  <div
                    className="h-14 rounded-lg border border-slate-200 dark:border-slate-800"
                    style={{ backgroundColor: item.color }}
                  />
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {item.label}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    {item.color}
                  </p>
                </div>
              ))}
            </div>
            <div className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
              <p className="font-semibold text-slate-900 dark:text-slate-100">Tipografías</p>
              <p className="mt-1 text-slate-500 dark:text-slate-400">
                Títulos: <span className="font-semibold">{form.headingFont}</span>
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                Cuerpo: <span className="font-semibold">{form.bodyFont}</span>
              </p>
              <p className="mt-1 text-slate-500 dark:text-slate-400">
                Botones: <span className="font-semibold">{BUTTON_STYLE_LABELS[form.buttonStyle]}</span>
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                Bordes: {form.borderRadiusPx}px · Espaciado: {form.sectionSpacingPx}px
              </p>
            </div>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card hover={false} className="p-5 sm:p-6">
          <h2 className="mb-4 flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-slate-100">
            <Palette className="h-4 w-4 text-blue-500" aria-hidden="true" />
            Logotipo y favicon
          </h2>
          <div className="space-y-5">
            <MediaImagePicker
              label="Logotipo"
              value={form.logoMediaId}
              media={media}
              onChange={(id) => patch({ logoMediaId: id })}
              onUpload={(file) => handleUploadImage("logoMediaId", file)}
              uploading={uploading}
            />
            <MediaImagePicker
              label="Favicon"
              value={form.faviconMediaId}
              media={media}
              onChange={(id) => patch({ faviconMediaId: id })}
              onUpload={(file) => handleUploadImage("faviconMediaId", file)}
              uploading={uploading}
              helperText="Se recomienda una imagen cuadrada de al menos 64×64px."
            />
          </div>
        </Card>

        <Card hover={false} className="p-5 sm:p-6">
          <h2 className="mb-4 font-display text-base font-bold text-slate-900 dark:text-slate-100">
            Colores principales y secundarios
          </h2>
          <div className="space-y-4">
            <ColorField
              label="Color primario"
              value={form.primaryColor}
              onChange={(value) => patch({ primaryColor: value })}
            />
            <ColorField
              label="Color secundario"
              value={form.secondaryColor}
              onChange={(value) => patch({ secondaryColor: value })}
            />
            <ColorField
              label="Color de acento"
              value={form.accentColor}
              onChange={(value) => patch({ accentColor: value })}
            />
          </div>
        </Card>

        <Card hover={false} className="p-5 sm:p-6">
          <h2 className="mb-4 flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-slate-100">
            <Type className="h-4 w-4 text-blue-500" aria-hidden="true" />
            Tipografías permitidas
          </h2>
          <div className="space-y-4">
            <div className="space-y-2">
              <label className={labelClass} htmlFor="theme-heading-font">
                Tipografía de títulos
              </label>
              <select
                id="theme-heading-font"
                value={form.headingFont}
                onChange={(event) => patch({ headingFont: event.target.value })}
                className={inputClass}
              >
                {allowedThemeFonts.map((font) => (
                  <option key={font} value={font}>
                    {font}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className={labelClass} htmlFor="theme-body-font">
                Tipografía de cuerpo
              </label>
              <select
                id="theme-body-font"
                value={form.bodyFont}
                onChange={(event) => patch({ bodyFont: event.target.value })}
                className={inputClass}
              >
                {allowedThemeFonts.map((font) => (
                  <option key={font} value={font}>
                    {font}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </Card>

        <Card hover={false} className="p-5 sm:p-6">
          <h2 className="mb-4 font-display text-base font-bold text-slate-900 dark:text-slate-100">
            Estilos de botones, bordes y espaciados
          </h2>
          <div className="space-y-4">
            <div className="space-y-2">
              <label className={labelClass} htmlFor="theme-button-style">
                Estilo de botones
              </label>
              <select
                id="theme-button-style"
                value={form.buttonStyle}
                onChange={(event) =>
                  patch({ buttonStyle: event.target.value as ThemeFormState["buttonStyle"] })
                }
                className={inputClass}
              >
                {allowedButtonStyles.map((style) => (
                  <option key={style} value={style}>
                    {BUTTON_STYLE_LABELS[style]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Radio de bordes permitido</span>
                <span className="font-semibold">{form.borderRadiusPx}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={32}
                value={form.borderRadiusPx}
                onChange={(event) => patch({ borderRadiusPx: Number(event.target.value) })}
                className="w-full accent-blue-500"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Espaciado entre secciones</span>
                <span className="font-semibold">{form.sectionSpacingPx}px</span>
              </div>
              <input
                type="range"
                min={16}
                max={160}
                step={4}
                value={form.sectionSpacingPx}
                onChange={(event) => patch({ sectionSpacingPx: Number(event.target.value) })}
                className="w-full accent-blue-500"
              />
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Valores permitidos: bordes 0–32px, espaciado 16–160px. El editor de
              secciones utiliza estos tokens sin permitir CSS libre.
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}

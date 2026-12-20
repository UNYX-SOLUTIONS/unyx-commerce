import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import type {
  MenuDto,
  MenuItemDto,
  MenuLinkType,
  MenuLocation,
  MenusByLocationDto,
} from "@unyx-commerce/shared-types";
import PageHeader from "@/components/common/PageHeader";
import Card from "@/components/common/Card";
import InfoBadge from "@/components/common/InfoBadge";
import LoadingSpinner from "@/components/common/LoadingSpinner";
import EmptyState from "@/components/common/EmptyState";
import ActionButton from "@/components/common/ActionButton";
import InputField from "@/components/common/InputField";
import Modal from "@/components/common/Modal";
import { useToast } from "@/hooks/useToast";
import { useCmsSite } from "@/modules/cms/hooks/useCmsSite";
import CmsNoSite from "@/modules/cms/components/CmsNoSite";
import { getMenus, updateMenuItems } from "@/modules/cms/services/cmsService";
import {
  MENU_LINK_TYPE_LABELS,
  MENU_LOCATION_LABELS,
} from "@/modules/comun/utils/labels";
import { getApiErrorMessage } from "@/utils/apiError";

interface DraftMenuItem {
  key: string;
  label: string;
  linkType: MenuLinkType;
  target: string;
  visible: boolean;
}

interface ItemFormState {
  label: string;
  linkType: MenuLinkType;
  target: string;
}

const inputClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition-all focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-800 dark:bg-slate-900";

const labelClass = "block text-sm font-semibold text-slate-900 dark:text-slate-100";

function toDraftItem(item: MenuItemDto): DraftMenuItem {
  return {
    key: item.id,
    label: item.label,
    linkType: item.linkType,
    target: item.target,
    visible: item.visible,
  };
}

function validateItem(form: ItemFormState): string {
  if (!form.label.trim()) return "La etiqueta es obligatoria.";
  if (!form.target.trim()) return "El destino es obligatorio.";

  if (form.linkType === "INTERNAL") {
    const hasInvalidChars = Array.from(form.target).some((char) => {
      const code = char.charCodeAt(0);
      return code <= 0x1f || code === 0x7f || /\s/.test(char);
    });
    const valid =
      form.target.startsWith("/") && !form.target.startsWith("//") && !hasInvalidChars;
    if (!valid) {
      return "El enlace interno debe iniciar con / y no contener espacios.";
    }
    return "";
  }

  try {
    const url = new URL(form.target);
    if (url.protocol !== "https:") return "Solo se permiten URLs externas HTTPS.";
  } catch {
    return "Ingresa una URL externa válida (https://...).";
  }
  return "";
}

export default function MenusPage() {
  const { tenantId, siteId, site, ready } = useCmsSite();
  const { showSuccess, showError } = useToast();
  const scope = useMemo(() => ({ tenantId, siteId }), [tenantId, siteId]);

  const [menus, setMenus] = useState<MenusByLocationDto | null>(null);
  const [location, setLocation] = useState<MenuLocation>("HEADER");
  const [drafts, setDrafts] = useState<Record<MenuLocation, DraftMenuItem[]>>({
    HEADER: [],
    FOOTER: [],
  });
  const [dirty, setDirty] = useState<Record<MenuLocation, boolean>>({
    HEADER: false,
    FOOTER: false,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [itemForm, setItemForm] = useState<ItemFormState>({
    label: "",
    linkType: "INTERNAL",
    target: "/",
  });
  const [itemError, setItemError] = useState("");

  const applyMenus = useCallback((data: MenusByLocationDto) => {
    setMenus(data);
    setDrafts({
      HEADER: data.header.items.map(toDraftItem),
      FOOTER: data.footer.items.map(toDraftItem),
    });
    setDirty({ HEADER: false, FOOTER: false });
  }, []);

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      setLoading(true);
      setError("");
      const data = await getMenus(scope);
      applyMenus(data);
    } catch (loadError) {
      setError(getApiErrorMessage(loadError, "No fue posible cargar los menús."));
    } finally {
      setLoading(false);
    }
  }, [applyMenus, ready, scope]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!ready) {
    return <CmsNoSite title="Menús" />;
  }

  const currentItems = drafts[location];
  const currentDirty = dirty[location];
  const currentMenu: MenuDto | null = menus
    ? location === "HEADER"
      ? menus.header
      : menus.footer
    : null;

  const updateItems = (next: DraftMenuItem[]) => {
    setDrafts((current) => ({ ...current, [location]: next }));
    setDirty((current) => ({ ...current, [location]: true }));
  };

  const moveItem = (key: string, direction: -1 | 1) => {
    const index = currentItems.findIndex((item) => item.key === key);
    const targetIndex = index + direction;
    if (index < 0 || targetIndex < 0 || targetIndex >= currentItems.length) return;
    const next = [...currentItems];
    [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
    updateItems(next);
  };

  const toggleVisible = (key: string) => {
    updateItems(
      currentItems.map((item) =>
        item.key === key ? { ...item, visible: !item.visible } : item
      )
    );
  };

  const openAddModal = () => {
    setEditingKey(null);
    setItemForm({ label: "", linkType: "INTERNAL", target: "/" });
    setItemError("");
    setItemModalOpen(true);
  };

  const openEditModal = (item: DraftMenuItem) => {
    setEditingKey(item.key);
    setItemForm({
      label: item.label,
      linkType: item.linkType,
      target: item.target,
    });
    setItemError("");
    setItemModalOpen(true);
  };

  const handleSaveItem = () => {
    const validation = validateItem(itemForm);
    if (validation) {
      setItemError(validation);
      return;
    }

    const normalized: ItemFormState = {
      label: itemForm.label.trim(),
      linkType: itemForm.linkType,
      target: itemForm.target.trim(),
    };

    if (editingKey) {
      updateItems(
        currentItems.map((item) =>
          item.key === editingKey ? { ...item, ...normalized } : item
        )
      );
    } else {
      updateItems([
        ...currentItems,
        { key: crypto.randomUUID(), ...normalized, visible: true },
      ]);
    }

    setItemModalOpen(false);
  };

  const handleRemove = (key: string) => {
    updateItems(currentItems.filter((item) => item.key !== key));
  };

  const handleSaveMenu = async () => {
    if (!menus || !currentMenu) return;
    const invalid = currentItems
      .map((item) => validateItem(item))
      .find((message) => Boolean(message));
    if (invalid) {
      showError(invalid);
      return;
    }

    try {
      setSaving(true);
      const updatedMenu = await updateMenuItems(
        scope,
        currentMenu.id,
        currentItems.map((item) => ({
          label: item.label,
          linkType: item.linkType,
          target: item.target,
          visible: item.visible,
        }))
      );
      setMenus((current) => {
        if (!current) return current;
        return location === "HEADER"
          ? { ...current, header: updatedMenu }
          : { ...current, footer: updatedMenu };
      });
      setDrafts((current) => ({
        ...current,
        [location]: updatedMenu.items.map(toDraftItem),
      }));
      setDirty((current) => ({ ...current, [location]: false }));
      showSuccess(
        `${MENU_LOCATION_LABELS[location]}: menú guardado (revisión ${updatedMenu.revision}).`
      );
    } catch (saveError) {
      showError(getApiErrorMessage(saveError, "No fue posible guardar el menú."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full space-y-6">
      <PageHeader
        title="Menús"
        subtitle={`Navegación de encabezado y pie del sitio ${site?.name ?? ""}`}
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
              onClick={() => void handleSaveMenu()}
              disabled={saving || !currentDirty || location === undefined}
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              {saving ? "Guardando..." : "Guardar menú"}
            </ActionButton>
          </div>
        }
      />

      <InfoBadge variant="info">
        Configura los menús de encabezado y pie de página. Los cambios se guardan
        y se exponen en la API pública al confirmar; en esta fase los menús no
        tienen borrador independiente.
      </InfoBadge>

      {error && <InfoBadge variant="error">{error}</InfoBadge>}

      <div className="flex flex-wrap items-center gap-2">
        {(["HEADER", "FOOTER"] as MenuLocation[]).map((itemLocation) => (
          <button
            key={itemLocation}
            type="button"
            onClick={() => setLocation(itemLocation)}
            className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition-colors ${
              location === itemLocation
                ? "border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-400"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800"
            }`}
          >
            {MENU_LOCATION_LABELS[itemLocation]}
            {dirty[itemLocation] && (
              <span
                className="h-1.5 w-1.5 rounded-full bg-amber-500"
                title="Cambios sin guardar"
                aria-label="Cambios sin guardar"
              />
            )}
          </button>
        ))}
        {currentDirty && (
          <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">
            Cambios sin guardar
          </span>
        )}
      </div>

      <Card hover={false}>
        <div className="flex flex-col gap-2 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              {MENU_LOCATION_LABELS[location]}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {currentItems.length} elemento(s)
              {currentMenu ? ` · Revisión guardada ${currentMenu.revision}` : ""}
            </p>
          </div>
          <ActionButton size="sm" variant="secondary" onClick={openAddModal}>
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Agregar elemento
          </ActionButton>
        </div>

        <div className="p-4 sm:p-5">
          {loading ? (
            <div className="flex justify-center py-10">
              <LoadingSpinner size="md" />
            </div>
          ) : currentItems.length === 0 ? (
            <EmptyState
              title="Menú vacío"
              description="Agrega elementos de navegación internos o externos para este menú."
              action={
                <ActionButton size="sm" onClick={openAddModal}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Agregar elemento
                </ActionButton>
              }
            />
          ) : (
            <ul className="space-y-2">
              {currentItems.map((item, index) => (
                <li
                  key={item.key}
                  className={`flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between ${
                    item.visible
                      ? "border-slate-200 dark:border-slate-800"
                      : "border-dashed border-slate-200 bg-slate-50 opacity-70 dark:border-slate-800 dark:bg-slate-950"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {item.label}
                      </p>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                        {MENU_LINK_TYPE_LABELS[item.linkType]}
                      </span>
                      {!item.visible && (
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-amber-600 dark:text-amber-400">
                          Oculto
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate font-mono text-xs text-blue-600 dark:text-blue-400">
                      {item.target}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => moveItem(item.key, -1)}
                      disabled={index === 0}
                      aria-label="Subir elemento"
                      title="Subir elemento"
                      className="rounded p-1.5 text-slate-500 transition-colors hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
                    >
                      <ChevronUp className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveItem(item.key, 1)}
                      disabled={index === currentItems.length - 1}
                      aria-label="Bajar elemento"
                      title="Bajar elemento"
                      className="rounded p-1.5 text-slate-500 transition-colors hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
                    >
                      <ChevronDown className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleVisible(item.key)}
                      aria-label={item.visible ? "Ocultar elemento" : "Mostrar elemento"}
                      title={item.visible ? "Ocultar elemento" : "Mostrar elemento"}
                      className="rounded p-1.5 text-slate-500 transition-colors hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                    >
                      {item.visible ? (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      aria-label="Editar elemento"
                      title="Editar elemento"
                      className="rounded p-1.5 text-slate-500 transition-colors hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                    >
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(item.key)}
                      aria-label="Quitar elemento"
                      title="Quitar elemento"
                      className="rounded p-1.5 text-rose-500 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      <Modal
        open={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        title={editingKey ? "Editar elemento de menú" : "Agregar elemento de menú"}
        size="md"
      >
        <div className="space-y-4">
          <InputField
            label="Etiqueta"
            value={itemForm.label}
            onChange={(event) =>
              setItemForm((current) => ({ ...current, label: event.target.value }))
            }
            placeholder="Inicio"
            required
          />

          <div className="space-y-2">
            <label className={labelClass} htmlFor="menu-item-link-type">
              Tipo de enlace
            </label>
            <select
              id="menu-item-link-type"
              value={itemForm.linkType}
              onChange={(event) =>
                setItemForm((current) => ({
                  ...current,
                  linkType: event.target.value as MenuLinkType,
                  target: event.target.value === "EXTERNAL" ? "https://" : "/",
                }))
              }
              className={inputClass}
            >
              <option value="INTERNAL">Enlace interno</option>
              <option value="EXTERNAL">Enlace externo</option>
            </select>
          </div>

          <InputField
            label={itemForm.linkType === "INTERNAL" ? "Ruta interna" : "URL externa"}
            value={itemForm.target}
            onChange={(event) =>
              setItemForm((current) => ({ ...current, target: event.target.value }))
            }
            placeholder={itemForm.linkType === "INTERNAL" ? "/contacto o /#asesorias" : "https://ejemplo.com"}
            inputClassName="font-mono"
            required
          />

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {itemForm.linkType === "INTERNAL"
              ? "Debe iniciar con / y no contener espacios."
              : "Solo se permiten URLs HTTPS."}
          </p>

          {itemError && <InfoBadge variant="error">{itemError}</InfoBadge>}

          <div className="flex justify-end gap-2">
            <ActionButton variant="secondary" onClick={() => setItemModalOpen(false)}>
              Cancelar
            </ActionButton>
            <ActionButton onClick={handleSaveItem}>
              {editingKey ? "Guardar cambios" : "Agregar elemento"}
            </ActionButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}

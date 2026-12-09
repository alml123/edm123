"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Save } from "lucide-react";
import { toast } from "sonner";

import { adminFetch, jsonBody } from "../../admin-api";
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "../../components/admin/empty-state";
import { PageHeader } from "../../components/admin/page-header";
import { useOptionalStoreScope } from "../../store-scope";
import { Button } from "../../../../components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../../../components/ui/card";
import { useDocumentLocale } from "../../use-document-locale";

export interface BrandKit {
  primary_color: string;
  accent_color: string;
  background_color: string;
  text_color: string;
  heading_font: string;
  body_font: string;
  button_radius: number;
  tagline: string;
  instagram_url: string;
  facebook_url: string;
  tiktok_url: string;
  logo_on_dark_url: string;
}

// Mirrors BRAND_FONT_STACKS in @ermes/core/brand-kit (UI must not import db/core runtime).
const FONTS: Record<string, { label: string; stack: string }> = {
  "helvetica-neue": {
    label: "Helvetica Neue",
    stack: "'Helvetica Neue', Helvetica, Arial, sans-serif",
  },
  raleway: {
    label: "Raleway",
    stack: "Raleway, 'Helvetica Neue', Helvetica, Arial, sans-serif",
  },
  inter: {
    label: "Inter",
    stack: "Inter, 'Helvetica Neue', Helvetica, Arial, sans-serif",
  },
  futura: {
    label: "Futura",
    stack: "Futura, 'Trebuchet MS', Arial, sans-serif",
  },
  "system-ui": {
    label: "System UI",
    stack:
      "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif",
  },
  georgia: { label: "Georgia", stack: "Georgia, 'Times New Roman', serif" },
  garamond: {
    label: "EB Garamond",
    stack: "'EB Garamond', Garamond, Georgia, serif",
  },
  "cormorant-garamond": {
    label: "Cormorant Garamond",
    stack: "'Cormorant Garamond', Garamond, Georgia, serif",
  },
  "playfair-display": {
    label: "Playfair Display",
    stack: "'Playfair Display', Georgia, serif",
  },
};

const copy = {
  zh: {
    title: "品牌套件",
    description:
      "每个店铺独立的品牌色、字体、按钮和社媒链接。只作为新的合并变量（brand_*）提供给邮件，不会改动任何现有模板或流程。",
    noStore: "请先在顶部选择店铺。",
    loading: "正在加载品牌套件",
    save: "保存",
    saved: "品牌套件已保存",
    failed: "保存失败",
    colors: "色彩",
    primary: "主色（按钮、强调）",
    accent: "辅助色（细节、分隔线）",
    background: "背景色",
    text: "正文色",
    type: "字体与形状",
    heading: "标题字体",
    body: "正文字体",
    radius: "按钮圆角",
    voice: "品牌语与社媒",
    tagline: "品牌语（页脚一句话）",
    taglinePh: "例如：Ceremonial grade, quietly made.",
    preview: "预览",
    previewHeading: "新品已上架",
    previewBody:
      "这是一段示例正文，用来查看品牌字体、颜色与按钮在邮件中的效果。",
    previewButton: "立即选购",
    variables: "合并变量",
    variablesHint:
      "在模板 HTML 中使用这些变量即可跟随品牌套件。现有模板不会自动改变。",
    copied: "已复制",
    snippet: "按钮示例",
    scope: (name: string) => `当前店铺：${name}`,
    darkLogo: "深色背景用 Logo（浅色版，https）",
    darkLogoHint:
      "用在深色背景上：退订页、偏好设置页，或模板里的深色区块。邮件页头的 Logo 不变，仍在店铺设置里。",
  },
  en: {
    title: "Brand kit",
    description:
      "Each store's own colours, fonts, button style and social links. Exposed to emails only as new merge variables (brand_*); no existing template or flow is changed.",
    noStore: "Choose a store at the top first.",
    loading: "Loading brand kit",
    save: "Save",
    saved: "Brand kit saved",
    failed: "Save failed",
    colors: "Colour",
    primary: "Primary (buttons, emphasis)",
    accent: "Accent (details, rules)",
    background: "Background",
    text: "Body text",
    type: "Type & shape",
    heading: "Heading font",
    body: "Body font",
    radius: "Button radius",
    voice: "Tagline & social",
    tagline: "Tagline (one line in the footer)",
    taglinePh: "e.g. Ceremonial grade, quietly made.",
    preview: "Preview",
    previewHeading: "New arrivals",
    previewBody:
      "Sample body copy to check how the brand fonts, colours and button read in an email.",
    previewButton: "Shop now",
    variables: "Merge variables",
    variablesHint:
      "Use these in template HTML to follow the brand kit. Existing templates don't change on their own.",
    copied: "Copied",
    snippet: "Button snippet",
    scope: (name: string) => `Store: ${name}`,
    darkLogo: "Logo for dark backgrounds (light version, https)",
    darkLogoHint:
      "Used on dark backgrounds: unsubscribe and preference pages, or dark blocks in templates. The email header logo is unchanged and stays in store settings.",
  },
} as const;

const VARIABLES = [
  "brand_primary_color",
  "brand_accent_color",
  "brand_background_color",
  "brand_text_color",
  "brand_heading_font",
  "brand_body_font",
  "brand_button_radius",
  "brand_tagline",
  "brand_instagram_url",
  "brand_facebook_url",
  "brand_tiktok_url",
  "brand_logo_on_dark_url",
] as const;

const BUTTON_SNIPPET = `<a href="{{store_url}}" style="display:inline-block;padding:14px 28px;background:{{brand_primary_color}};color:{{brand_background_color}};border-radius:{{brand_button_radius}};font-family:{{brand_body_font}};text-decoration:none;letter-spacing:.08em;text-transform:uppercase;font-size:12px">Shop now</a>`;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

const inputClass =
  "h-9 w-full rounded-md border bg-transparent px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label}>
      <div className="flex items-center gap-2">
        <input
          aria-label={label}
          className="h-9 w-12 cursor-pointer rounded-md border bg-transparent p-1"
          onChange={(event) => onChange(event.target.value.toUpperCase())}
          type="color"
          value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : "#000000"}
        />
        <input
          className={inputClass + " font-mono uppercase"}
          maxLength={7}
          onChange={(event) => onChange(event.target.value.trim())}
          value={value}
        />
      </div>
    </Field>
  );
}

export function useBrandKit(storeId: string | null) {
  return useQuery({
    enabled: Boolean(storeId),
    queryFn: () =>
      adminFetch<{ brand_kit: BrandKit }>(
        `brand-kit?store_id=${encodeURIComponent(storeId ?? "")}`,
      ).then((data) => data.brand_kit),
    queryKey: ["messaging", "brand-kit", storeId],
  });
}

export default function BrandKitPage() {
  const locale = useDocumentLocale();
  const t = copy[locale];
  const scope = useOptionalStoreScope();
  const storeId = scope?.storeId ?? null;
  const query = useBrandKit(storeId);
  const queryClient = useQueryClient();
  const [kit, setKit] = useState<BrandKit | null>(null);

  useEffect(() => {
    if (query.data) setKit(query.data);
  }, [query.data]);

  const save = useMutation({
    mutationFn: (value: BrandKit) =>
      adminFetch<{ brand_kit: BrandKit }>("brand-kit", {
        ...jsonBody({ ...value, store_id: storeId }),
      }),
    onError: (error) =>
      toast.error(error instanceof Error ? error.message : t.failed),
    onSuccess: () => {
      toast.success(t.saved);
      void queryClient.invalidateQueries({
        queryKey: ["messaging", "brand-kit", storeId],
      });
    },
  });

  const header = (
    <PageHeader
      actions={
        <Button
          disabled={!kit || save.isPending}
          onClick={() => kit && save.mutate(kit)}
          size="sm"
        >
          <Save className="size-4" />
          {t.save}
        </Button>
      }
      description={t.description}
      title={t.title}
    />
  );

  if (!storeId) {
    return (
      <div className="grid gap-6">
        {header}
        <EmptyState message={t.noStore} />
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="grid gap-6">
        {header}
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  }
  if (!kit) {
    return (
      <div className="grid gap-6">
        {header}
        <LoadingState label={t.loading} />
      </div>
    );
  }

  const set = <K extends keyof BrandKit>(key: K, value: BrandKit[K]) =>
    setKit((current) => (current ? { ...current, [key]: value } : current));
  const font = (key: string) =>
    FONTS[key]?.stack ?? FONTS["helvetica-neue"]!.stack;
  const copyText = (text: string) => {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => toast.success(t.copied));
  };

  return (
    <div className="grid gap-6">
      {header}
      {scope?.store ? (
        <p className="-mt-3 text-xs text-muted-foreground">
          {t.scope(scope.store.name)}
        </p>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="grid content-start gap-6">
          <Card className="rounded-lg">
            <CardHeader>
              <CardTitle className="text-base">{t.colors}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <ColorField
                label={t.primary}
                onChange={(value) => set("primary_color", value)}
                value={kit.primary_color}
              />
              <ColorField
                label={t.accent}
                onChange={(value) => set("accent_color", value)}
                value={kit.accent_color}
              />
              <ColorField
                label={t.background}
                onChange={(value) => set("background_color", value)}
                value={kit.background_color}
              />
              <ColorField
                label={t.text}
                onChange={(value) => set("text_color", value)}
                value={kit.text_color}
              />
            </CardContent>
          </Card>

          <Card className="rounded-lg">
            <CardHeader>
              <CardTitle className="text-base">{t.type}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Field label={t.heading}>
                <select
                  className={inputClass}
                  onChange={(event) => set("heading_font", event.target.value)}
                  value={kit.heading_font}
                >
                  {Object.entries(FONTS).map(([key, value]) => (
                    <option key={key} value={key}>
                      {value.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={t.body}>
                <select
                  className={inputClass}
                  onChange={(event) => set("body_font", event.target.value)}
                  value={kit.body_font}
                >
                  {Object.entries(FONTS).map(([key, value]) => (
                    <option key={key} value={key}>
                      {value.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={`${t.radius} · ${kit.button_radius}px`}>
                <input
                  max={32}
                  min={0}
                  onChange={(event) =>
                    set("button_radius", Number(event.target.value))
                  }
                  type="range"
                  value={kit.button_radius}
                />
              </Field>
            </CardContent>
          </Card>

          <Card className="rounded-lg">
            <CardHeader>
              <CardTitle className="text-base">{t.voice}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              <Field label={t.tagline}>
                <input
                  className={inputClass}
                  maxLength={140}
                  onChange={(event) => set("tagline", event.target.value)}
                  placeholder={t.taglinePh}
                  value={kit.tagline}
                />
              </Field>
              <Field label={t.darkLogo}>
                <input
                  className={inputClass}
                  onChange={(event) =>
                    set("logo_on_dark_url", event.target.value.trim())
                  }
                  placeholder="https://"
                  value={kit.logo_on_dark_url}
                />
                <span className="text-xs text-muted-foreground">
                  {t.darkLogoHint}
                </span>
              </Field>
              <div className="grid gap-4 sm:grid-cols-3">
                {(
                  [
                    ["instagram_url", "Instagram"],
                    ["facebook_url", "Facebook"],
                    ["tiktok_url", "TikTok"],
                  ] as const
                ).map(([key, label]) => (
                  <Field key={key} label={label}>
                    <input
                      className={inputClass}
                      onChange={(event) => set(key, event.target.value.trim())}
                      placeholder="https://"
                      value={kit[key]}
                    />
                  </Field>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="grid content-start gap-6">
          <Card className="rounded-lg">
            <CardHeader>
              <CardTitle className="text-base">{t.preview}</CardTitle>
            </CardHeader>
            <CardContent>
              <div
                className="overflow-hidden rounded-md border"
                style={{
                  background: kit.background_color,
                  color: kit.text_color,
                  fontFamily: font(kit.body_font),
                }}
              >
                <div className="px-8 pb-6 pt-8 text-center">
                  {kit.logo_on_dark_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      alt={scope?.store?.name ?? ""}
                      className="mx-auto h-7 w-auto object-contain"
                      src={kit.logo_on_dark_url}
                    />
                  ) : (
                    <div
                      className="text-[11px] uppercase"
                      style={{
                        color: kit.accent_color,
                        letterSpacing: "0.3em",
                      }}
                    >
                      {scope?.store?.name ?? ""}
                    </div>
                  )}
                  <div
                    className="mx-auto my-5 h-px w-10"
                    style={{ background: kit.accent_color }}
                  />
                  <h2
                    className="text-2xl"
                    style={{
                      fontFamily: font(kit.heading_font),
                      fontWeight: 400,
                    }}
                  >
                    {t.previewHeading}
                  </h2>
                  <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed opacity-80">
                    {t.previewBody}
                  </p>
                  <span
                    className="mt-6 inline-block px-7 py-3 text-xs uppercase"
                    style={{
                      background: kit.primary_color,
                      borderRadius: kit.button_radius,
                      color: kit.background_color,
                      letterSpacing: "0.08em",
                    }}
                  >
                    {t.previewButton}
                  </span>
                </div>
                <div
                  className="border-t px-8 py-5 text-center text-xs"
                  style={{ borderColor: kit.accent_color + "33" }}
                >
                  {kit.tagline ? (
                    <p className="italic opacity-80">{kit.tagline}</p>
                  ) : null}
                  <p
                    className="mt-2 space-x-3"
                    style={{ color: kit.accent_color }}
                  >
                    {kit.instagram_url ? <span>Instagram</span> : null}
                    {kit.facebook_url ? <span>Facebook</span> : null}
                    {kit.tiktok_url ? <span>TikTok</span> : null}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="rounded-lg">
            <CardHeader>
              <CardTitle className="text-base">{t.variables}</CardTitle>
              <p className="text-xs text-muted-foreground">{t.variablesHint}</p>
            </CardHeader>
            <CardContent className="grid gap-3">
              <div className="flex flex-wrap gap-2">
                {VARIABLES.map((name) => (
                  <button
                    className="rounded border px-2 py-1 font-mono text-xs hover:bg-muted"
                    key={name}
                    onClick={() => copyText(`{{${name}}}`)}
                    type="button"
                  >
                    {`{{${name}}}`}
                  </button>
                ))}
              </div>
              <div className="grid gap-1.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{t.snippet}</span>
                  <Button
                    onClick={() => copyText(BUTTON_SNIPPET)}
                    size="sm"
                    variant="ghost"
                  >
                    <Copy className="size-3.5" />
                  </Button>
                </div>
                <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-md bg-muted p-3 font-mono text-[11px] leading-relaxed">
                  {BUTTON_SNIPPET}
                </pre>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

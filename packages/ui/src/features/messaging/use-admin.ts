"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { adminFetch, deleteInit, jsonBody, patchBody } from "./admin-api";
import { useOptionalStoreScope } from "./store-scope";
import type {
  AdminSettings,
  AdminSettingsUpdate,
  CampaignAnalytics,
  DashboardStats,
  DeliverabilityAnalytics,
  DeliveryHistoryPage,
  PerformanceSummary,
  SalesAnalytics,
  EmailCampaign,
  EmailEvent,
  EmailFlow,
  EmailFlowRun,
  EmailSubscriber,
  EmailList,
  EmailSegment,
  EmailTemplate,
  MessageSuppression,
  SignupForm,
  SignupFormExperiment,
  SignupFormExperimentDetail,
  SignupFormVersion,
  SignupFormAnalytics,
  TemplatePreview,
  TriggerMetric,
} from "./admin-types";

type CollectionKey =
  | "email_campaigns"
  | "email_events"
  | "email_flow_runs"
  | "email_flows"
  | "email_lists"
  | "email_subscribers"
  | "email_segments"
  | "email_templates"
  | "message_suppressions"
  | "signup_forms";

function collection<T>(key: CollectionKey) {
  return (payload: Record<string, unknown>) => (payload[key] ?? []) as T[];
}

function withStoreQuery(path: string, storeId: string | null | undefined) {
  if (!storeId) return path;
  return `${path}${path.includes("?") ? "&" : "?"}store_id=${encodeURIComponent(storeId)}`;
}

function useActiveStoreId() {
  return useOptionalStoreScope()?.storeId ?? null;
}

export function useDashboardStats() {
  const storeId = useActiveStoreId();
  return useQuery({
    enabled: Boolean(storeId),
    queryFn: () =>
      adminFetch<{ stats: DashboardStats }>(
        withStoreQuery("dashboard", storeId),
      ).then((data) => data.stats),
    queryKey: ["messaging", "dashboard", storeId],
  });
}

export function useDeliverabilityAnalytics(days: number) {
  const storeId = useActiveStoreId();
  return useQuery({
    enabled: Boolean(storeId),
    queryFn: () =>
      adminFetch<{ analytics: DeliverabilityAnalytics }>(
        withStoreQuery(`analytics?days=${days}`, storeId),
      ).then((data) => data.analytics),
    queryKey: ["messaging", "analytics", storeId, days],
  });
}

export function useSalesAnalytics(days: number) {
  const storeId = useActiveStoreId();
  return useQuery({
    enabled: Boolean(storeId),
    queryFn: () =>
      adminFetch<{ sales: SalesAnalytics }>(
        withStoreQuery(`sales-analytics?days=${days}`, storeId),
      ).then((data) => data.sales),
    queryKey: ["messaging", "sales-analytics", storeId, days],
  });
}

export function usePerformanceSummary(days: number) {
  const storeId = useActiveStoreId();
  return useQuery({
    enabled: Boolean(storeId),
    queryFn: () =>
      adminFetch<{ performance: PerformanceSummary }>(
        withStoreQuery(`performance-summary?days=${days}`, storeId),
      ).then((data) => data.performance),
    queryKey: ["messaging", "performance-summary", storeId, days],
  });
}

export function useSettings() {
  return useQuery({
    queryFn: () =>
      adminFetch<{ settings: AdminSettings }>("settings").then(
        (data) => data.settings,
      ),
    queryKey: ["messaging", "settings"],
  });
}

export function useUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values: AdminSettingsUpdate) =>
      adminFetch<{ settings: AdminSettings }>("settings", {
        body: JSON.stringify(values),
        method: "PUT",
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["messaging", "settings"] }),
  });
}

export function useEmailTemplates() {
  const storeId = useActiveStoreId();
  return useQuery({
    enabled: Boolean(storeId),
    queryFn: () =>
      adminFetch<Record<string, unknown>>(
        withStoreQuery("email-templates", storeId),
      ).then(collection<EmailTemplate>("email_templates")),
    queryKey: ["messaging", "email-templates", storeId],
  });
}

export function useEmailCampaigns() {
  const storeId = useActiveStoreId();
  return useQuery({
    enabled: Boolean(storeId),
    queryFn: () =>
      adminFetch<Record<string, unknown>>(
        withStoreQuery("email-campaigns", storeId),
      ).then(collection<EmailCampaign>("email_campaigns")),
    queryKey: ["messaging", "email-campaigns", storeId],
  });
}

export function useEmailFlows() {
  const storeId = useActiveStoreId();
  return useQuery({
    enabled: Boolean(storeId),
    queryFn: () =>
      adminFetch<Record<string, unknown>>(
        withStoreQuery("email-flows", storeId),
      ).then(collection<EmailFlow>("email_flows")),
    queryKey: ["messaging", "email-flows", storeId],
  });
}

export function useEmailFlowRuns() {
  return useQuery({
    queryFn: () =>
      adminFetch<Record<string, unknown>>("email-flow-runs").then(
        collection<EmailFlowRun>("email_flow_runs"),
      ),
    queryKey: ["messaging", "email-flow-runs"],
  });
}

export function useEmailSubscribers(options?: {
  limit?: number;
  offset?: number;
  q?: string;
}) {
  const storeId = useActiveStoreId();
  const limit = options?.limit ?? 50;
  const offset = options?.offset ?? 0;
  const q = options?.q?.trim() || "";
  return useQuery({
    enabled: Boolean(storeId),
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("limit", String(limit));
      params.set("offset", String(offset));
      if (q) params.set("q", q);
      const path = withStoreQuery(
        `email-subscribers?${params.toString()}`,
        storeId,
      );
      const payload = await adminFetch<{
        email_subscribers?: EmailSubscriber[];
        total?: number;
      }>(path);
      return {
        items: (payload.email_subscribers ?? []) as EmailSubscriber[],
        total: Number(payload.total ?? payload.email_subscribers?.length ?? 0),
      };
    },
    queryKey: ["messaging", "email-subscribers", storeId, limit, offset, q],
  });
}

export function useEmailSegments() {
  const storeId = useActiveStoreId();
  return useQuery({
    enabled: Boolean(storeId),
    queryFn: () =>
      adminFetch<Record<string, unknown>>(
        withStoreQuery("email-segments", storeId),
      ).then(collection<EmailSegment>("email_segments")),
    queryKey: ["messaging", "email-segments", storeId],
  });
}

export function useEmailLists() {
  const storeId = useActiveStoreId();
  return useQuery({
    enabled: Boolean(storeId),
    queryFn: () =>
      adminFetch<Record<string, unknown>>(
        withStoreQuery("email-lists", storeId),
      ).then(collection<EmailList>("email_lists")),
    queryKey: ["messaging", "email-lists", storeId],
  });
}

export function useSubscriberTags() {
  const storeId = useActiveStoreId();
  return useQuery({
    enabled: Boolean(storeId),
    queryFn: () =>
      adminFetch<{ tags: string[] }>(
        withStoreQuery("email-subscribers/tags", storeId),
      ).then((data) => data.tags),
    queryKey: ["messaging", "email-subscribers", "tags", storeId],
  });
}

export function useTriggerMetrics() {
  return useQuery({
    queryFn: () =>
      adminFetch<{ metrics: TriggerMetric[] }>("metrics").then(
        (data) => data.metrics,
      ),
    queryKey: ["messaging", "metrics"],
  });
}

export function useCampaignAnalytics(campaignId?: string) {
  return useQuery({
    enabled: Boolean(campaignId),
    queryFn: () =>
      adminFetch<{ analytics: CampaignAnalytics }>(
        `email-campaigns/${campaignId}/analytics`,
      ).then((data) => data.analytics),
    queryKey: ["messaging", "email-campaigns", campaignId, "analytics"],
  });
}

export function useFlowDeliveryHistory(
  flowId?: string,
  options?: { limit?: number; offset?: number; templateId?: string },
) {
  const limit = options?.limit ?? 100;
  const offset = options?.offset ?? 0;
  const templateId = options?.templateId;
  return useQuery({
    enabled: Boolean(flowId),
    queryFn: () => {
      const params = new URLSearchParams();
      params.set("limit", String(limit));
      params.set("offset", String(offset));
      if (templateId) params.set("template_id", templateId);
      return adminFetch<DeliveryHistoryPage>(
        `email-flows/${flowId}/recipients?${params.toString()}`,
      );
    },
    queryKey: [
      "messaging",
      "email-flows",
      flowId,
      "recipients",
      limit,
      offset,
      templateId ?? null,
    ],
  });
}

export function useCampaignDeliveryHistory(
  campaignId?: string,
  options?: { limit?: number; offset?: number },
) {
  const limit = options?.limit ?? 100;
  const offset = options?.offset ?? 0;
  return useQuery({
    enabled: Boolean(campaignId),
    queryFn: () => {
      const params = new URLSearchParams();
      params.set("limit", String(limit));
      params.set("offset", String(offset));
      return adminFetch<DeliveryHistoryPage>(
        `email-campaigns/${campaignId}/recipients?${params.toString()}`,
      );
    },
    queryKey: [
      "messaging",
      "email-campaigns",
      campaignId,
      "recipients",
      limit,
      offset,
    ],
  });
}

export function useSignupForms() {
  const storeId = useActiveStoreId();
  return useQuery({
    enabled: Boolean(storeId),
    queryFn: () =>
      adminFetch<Record<string, unknown>>(
        withStoreQuery("signup-forms", storeId),
      ).then(collection<SignupForm>("signup_forms")),
    queryKey: ["messaging", "signup-forms", storeId],
  });
}

export function useSignupFormAnalytics(
  days = 30,
  device = "all",
  window?: { from: string; to: string },
) {
  const query = new URLSearchParams({ days: String(days) });
  if (device !== "all") query.set("device", device);
  if (window) {
    query.set("from_date", window.from);
    query.set("to_date", window.to);
  }
  return useQuery({
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: () =>
      adminFetch<{ analytics: SignupFormAnalytics }>(
        `signup-forms/analytics?${query}`,
      ).then((data) => data.analytics),
    queryKey: [
      "messaging",
      "signup-forms",
      "analytics",
      days,
      device,
      window?.from,
      window?.to,
    ],
  });
}

export function useSignupForm(id: string | null) {
  return useQuery({
    enabled: Boolean(id),
    queryFn: () =>
      adminFetch<{ signup_form: SignupForm }>(`signup-forms/${id}`).then(
        (data) => data.signup_form,
      ),
    queryKey: ["messaging", "signup-forms", id],
  });
}

export function useSignupFormVersions(id: string | null) {
  return useQuery({
    enabled: Boolean(id),
    queryFn: () =>
      adminFetch<{ versions: SignupFormVersion[] }>(
        `v2/signup-forms/${id}/versions`,
      ).then((data) => data.versions),
    queryKey: ["messaging", "signup-forms", id, "versions"],
  });
}

export function useSignupFormVersion(
  formId: string | null,
  versionId: string | null,
) {
  return useQuery({
    enabled: Boolean(formId && versionId),
    queryFn: () =>
      adminFetch<{ version: SignupFormVersion }>(
        `v2/signup-forms/${formId}/versions/${versionId}`,
      ).then((data) => data.version),
    queryKey: ["messaging", "signup-forms", formId, "versions", versionId],
  });
}

export function useSignupFormExperiments(formId: string | null) {
  return useQuery({
    enabled: Boolean(formId),
    queryFn: () =>
      adminFetch<SignupFormExperiment[]>(`signup-forms/${formId}/experiments`),
    queryKey: ["messaging", "signup-forms", formId, "experiments"],
  });
}

export function useSignupFormExperiment(experimentId: string | null) {
  return useQuery({
    enabled: Boolean(experimentId),
    queryFn: () =>
      adminFetch<SignupFormExperimentDetail>(
        `form-experiments/${experimentId}`,
      ),
    queryKey: ["messaging", "form-experiments", experimentId],
  });
}

export function useCreateSignupFormExperiment(formId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      adminFetch<SignupFormExperiment>(
        `signup-forms/${formId}/experiments`,
        jsonBody(payload),
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ["messaging", "signup-forms", formId, "experiments"],
      }),
  });
}

export function useUpdateSignupFormExperiment(experimentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      adminFetch<SignupFormExperiment>(
        `form-experiments/${experimentId}`,
        patchBody(payload),
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ["messaging", "form-experiments", experimentId],
      }),
  });
}

export function useSignupFormExperimentAction(experimentId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ action, body }: { action: string; body?: unknown }) =>
      adminFetch<SignupFormExperiment>(
        `form-experiments/${experimentId}/${action}`,
        jsonBody(body ?? {}),
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["messaging", "form-experiments", experimentId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["messaging", "signup-forms"],
      });
    },
  });
}

export function useUpdateSignupFormExperimentVariant(
  experimentId: string | null,
  variantKey: string | null,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      document: Record<string, unknown>;
      name?: string;
    }) =>
      adminFetch<SignupFormExperiment>(
        `form-experiments/${experimentId}/variants/${variantKey}`,
        { body: JSON.stringify(payload), method: "PUT" },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["messaging", "form-experiments", experimentId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["messaging", "signup-forms"],
      });
    },
  });
}

export function useEmailEvents() {
  const storeId = useActiveStoreId();
  return useQuery({
    enabled: Boolean(storeId),
    queryFn: () =>
      adminFetch<Record<string, unknown>>(
        withStoreQuery("email-events", storeId),
      ).then(collection<EmailEvent>("email_events")),
    queryKey: ["messaging", "email-events", storeId],
  });
}

export function useMessageSuppressions() {
  const storeId = useActiveStoreId();
  return useQuery({
    enabled: Boolean(storeId),
    queryFn: () =>
      adminFetch<Record<string, unknown>>(
        withStoreQuery("message-suppressions?active=true", storeId),
      ).then(collection<MessageSuppression>("message_suppressions")),
    queryKey: ["messaging", "message-suppressions", storeId],
  });
}

export function useAdminCreate<TInput extends Record<string, unknown>>(
  resource: string,
  invalidate: string[],
) {
  const queryClient = useQueryClient();
  const storeId = useActiveStoreId();
  return useMutation({
    mutationFn: (input: TInput) => {
      const scoped =
        storeId &&
        !("store_id" in input) &&
        !("storeId" in input) &&
        [
          "email-campaigns",
          "email-flows",
          "email-lists",
          "email-subscribers",
          "email-segments",
          "email-templates",
          "message-suppressions",
          "signup-forms",
        ].includes(resource)
          ? { ...input, store_id: storeId }
          : input;
      return adminFetch(resource, jsonBody(scoped));
    },
    onSuccess: () => {
      for (const key of invalidate) {
        void queryClient.invalidateQueries({ queryKey: ["messaging", key] });
      }
    },
  });
}

export function useAdminPatch<TInput extends Record<string, unknown>>(
  resource: string,
  invalidate: string[],
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: TInput & { id: string }) =>
      adminFetch(`${resource}/${id}`, patchBody(input)),
    onSuccess: () => {
      for (const key of invalidate) {
        void queryClient.invalidateQueries({ queryKey: ["messaging", key] });
      }
    },
  });
}

export function useAdminDelete(resource: string, invalidate: string[]) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => adminFetch(`${resource}/${id}`, deleteInit()),
    onSuccess: () => {
      for (const key of invalidate) {
        void queryClient.invalidateQueries({ queryKey: ["messaging", key] });
      }
    },
  });
}

export function useDuplicateResource<TResult = Record<string, unknown>>(
  resource: "email-campaigns" | "email-flows" | "email-templates",
  invalidate: string[],
  resultKey: string,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      adminFetch<Record<string, TResult>>(
        `${resource}/${id}/duplicate`,
        jsonBody({}),
      ).then((payload) => payload[resultKey] as TResult),
    onSuccess: () => {
      for (const key of invalidate) {
        void queryClient.invalidateQueries({ queryKey: ["messaging", key] });
      }
    },
  });
}

export function useTemplatePreview(templateId?: string) {
  return useMutation({
    mutationFn: (context: Record<string, unknown>) => {
      if (!templateId)
        throw new Error("Template must be saved before previewing");
      return adminFetch<TemplatePreview>(
        `email-templates/${templateId}/preview`,
        jsonBody({ context }),
      );
    },
  });
}

export function useTemplateTestSend(templateId?: string) {
  return useMutation({
    mutationFn: (input: {
      email: string;
      context?: Record<string, unknown>;
    }) => {
      if (!templateId)
        throw new Error("Template must be saved before test send");
      return adminFetch<{
        dry_run?: boolean;
        message?: string;
        preview?: { html: string; subject: string };
      }>(
        `email-templates/${templateId}/send-test`,
        jsonBody({ ...input, request_id: crypto.randomUUID() }),
      );
    },
  });
}

"use client";

import { Plus, Save, Trash2, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "../../../../components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "../../../../components/ui/card";
import { Input } from "../../../../components/ui/input";
import { Textarea } from "../../../../components/ui/textarea";
import { adminFetch, jsonBody } from "../../admin-api";
import type { EmailList, EmailListMember } from "../../admin-types";
import {
  EmptyState,
  ErrorState,
  LoadingState,
} from "../../components/admin/empty-state";
import { PageHeader } from "../../components/admin/page-header";
import { StatusBadge } from "../../components/admin/status-badge";
import { useMessagingCompatibility } from "../../contract";
import { useStoreScope } from "../../store-scope";
import { useAdminCreate, useAdminPatch, useEmailLists } from "../../use-admin";
import { useDocumentLocale } from "../../use-document-locale";

const copy = {
  zh: {
    title: "列表",
    description: "静态名单（对标 Klaviyo Lists），手动维护成员，用于活动受众。",
    newList: "新建列表",
    savedLists: "已保存列表",
    loadingLists: "加载列表",
    members: (count: string) => `${count} 位成员`,
    noLists: "暂无列表。",
    editList: "编辑列表",
    newListTitle: "新建列表",
    name: "名称",
    namePlaceholder: "Newsletter",
    descriptionLabel: "描述",
    saveList: "保存列表",
    archive: "归档",
    nameRequired: "列表名称为必填项",
    listUpdated: "列表已更新",
    listCreated: "列表已创建",
    saveFailed: "保存列表失败",
    listArchived: "列表已归档",
    membersTitle: "成员",
    loadingMembers: "加载成员",
    noMembers: "此列表尚无成员。",
    addEmails: "添加邮箱（每行一个）",
    addMembers: "添加到列表",
    addFailed: "添加成员失败",
    added: (n: number) => `已添加 ${n} 位成员`,
    remove: "移除",
    removeFailed: "移除失败",
    removed: "已移除",
  },
  en: {
    title: "Lists",
    description:
      "Static lists (Klaviyo-style) with manual membership for campaign audiences.",
    newList: "New list",
    savedLists: "Saved lists",
    loadingLists: "Loading lists",
    members: (count: string) => `${count} members`,
    noLists: "No lists yet.",
    editList: "Edit list",
    newListTitle: "New list",
    name: "Name",
    namePlaceholder: "Newsletter",
    descriptionLabel: "Description",
    saveList: "Save list",
    archive: "Archive",
    nameRequired: "List name is required",
    listUpdated: "List updated",
    listCreated: "List created",
    saveFailed: "List save failed",
    listArchived: "List archived",
    membersTitle: "Members",
    loadingMembers: "Loading members",
    noMembers: "No members in this list yet.",
    addEmails: "Add emails (one per line)",
    addMembers: "Add to list",
    addFailed: "Could not add members",
    added: (n: number) => `Added ${n} members`,
    remove: "Remove",
    removeFailed: "Remove failed",
    removed: "Removed",
  },
} as const;

export default function ListsPage() {
  const locale = useDocumentLocale();
  const t = copy[locale];
  const compatibility = useMessagingCompatibility();
  const { storeId } = useStoreScope();
  const lists = useEmailLists();
  const create = useAdminCreate<{
    description: string | null;
    name: string;
    status: "active";
  }>("email-lists", ["email-lists"]);
  const update = useAdminPatch<{
    description: string | null;
    id: string;
    name: string;
    status: "active" | "archived";
  }>("email-lists", ["email-lists"]);

  const [selected, setSelected] = useState<EmailList | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [members, setMembers] = useState<EmailListMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [emailsText, setEmailsText] = useState("");
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    if (!selected) return;
    setName(selected.name);
    setDescription(selected.description ?? "");
    setEmailsText("");
    void loadMembers(selected.id);
  }, [selected]);

  async function loadMembers(listId: string) {
    setLoadingMembers(true);
    try {
      const result = await adminFetch<{ members: EmailListMember[] }>(
        `email-lists/${listId}/members?limit=200`,
      );
      setMembers(result.members ?? []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t.addFailed);
      setMembers([]);
    } finally {
      setLoadingMembers(false);
    }
  }

  function reset() {
    setSelected(null);
    setName("");
    setDescription("");
    setMembers([]);
    setEmailsText("");
  }

  async function save() {
    if (!name.trim()) {
      toast.error(t.nameRequired);
      return;
    }
    try {
      const input = {
        description: description.trim() || null,
        name: name.trim(),
        status: "active" as const,
      };
      if (selected) {
        await update.mutateAsync({ ...input, id: selected.id });
        toast.success(t.listUpdated);
      } else {
        await create.mutateAsync(input);
        toast.success(t.listCreated);
      }
      reset();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t.saveFailed);
    }
  }

  async function archive() {
    if (!selected || !compatibility.canEdit) return;
    try {
      await update.mutateAsync({
        description: selected.description ?? null,
        id: selected.id,
        name: selected.name,
        status: "archived",
      });
      toast.success(t.listArchived);
      reset();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t.saveFailed);
    }
  }

  async function addMembers() {
    if (!selected || !compatibility.canEdit) return;
    const emails = emailsText
      .split(/[\n,;]+/)
      .map((value) => value.trim())
      .filter((value) => value.includes("@"));
    if (!emails.length) return;
    setAdding(true);
    try {
      const result = await adminFetch<{ added: number; member_count: number }>(
        `email-lists/${selected.id}/members`,
        jsonBody({ emails, store_id: storeId ?? undefined }),
      );
      toast.success(t.added(result.added ?? 0));
      setEmailsText("");
      setSelected({
        ...selected,
        member_count: result.member_count ?? selected.member_count,
      });
      await loadMembers(selected.id);
      await lists.refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t.addFailed);
    } finally {
      setAdding(false);
    }
  }

  async function removeMember(email: string) {
    if (!selected || !compatibility.canEdit) return;
    try {
      const result = await adminFetch<{
        member_count: number;
        removed: number;
      }>(
        `email-lists/${selected.id}/members`,
        jsonBody({ action: "remove", emails: [email] }),
      );
      toast.success(t.removed);
      setSelected({
        ...selected,
        member_count: result.member_count ?? selected.member_count,
      });
      await loadMembers(selected.id);
      await lists.refetch();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t.removeFailed);
    }
  }

  return (
    <div className="grid gap-6">
      <PageHeader
        actions={
          <Button onClick={reset} variant="outline">
            <Plus className="size-4" />
            {t.newList}
          </Button>
        }
        description={t.description}
        title={t.title}
      />

      {lists.error ? (
        <ErrorState error={lists.error} onRetry={() => void lists.refetch()} />
      ) : null}

      <section className="grid gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle>{t.savedLists}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2">
            {lists.isPending ? (
              <LoadingState label={t.loadingLists} />
            ) : lists.error ? null : (lists.data ?? []).length ? (
              (lists.data ?? []).map((list) => (
                <button
                  className={`grid gap-1 rounded-md border p-3 text-left transition-colors hover:bg-accent ${
                    selected?.id === list.id ? "bg-accent" : ""
                  }`}
                  key={list.id}
                  onClick={() => setSelected(list)}
                  type="button"
                >
                  <span className="font-medium">{list.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {t.members(Number(list.member_count || 0).toLocaleString())}
                  </span>
                  <StatusBadge value={list.status} />
                </button>
              ))
            ) : (
              <EmptyState message={t.noLists} />
            )}
          </CardContent>
        </Card>

        <div className="grid gap-4">
          <Card>
            <CardHeader>
              <CardTitle>{selected ? t.editList : t.newListTitle}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4">
              <label className="grid gap-1.5 text-sm font-medium">
                {t.name}
                <Input
                  onChange={(event) => setName(event.target.value)}
                  placeholder={t.namePlaceholder}
                  value={name}
                />
              </label>
              <label className="grid gap-1.5 text-sm font-medium">
                {t.descriptionLabel}
                <Textarea
                  onChange={(event) => setDescription(event.target.value)}
                  rows={3}
                  value={description}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={
                    !compatibility.canEdit ||
                    create.isPending ||
                    update.isPending
                  }
                  onClick={() => void save()}
                >
                  <Save className="size-4" />
                  {t.saveList}
                </Button>
                {selected ? (
                  <Button
                    disabled={!compatibility.canEdit || update.isPending}
                    onClick={() => void archive()}
                    variant="outline"
                  >
                    <Trash2 className="size-4" />
                    {t.archive}
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>

          {selected ? (
            <Card>
              <CardHeader>
                <CardTitle>{t.membersTitle}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4">
                <label className="grid gap-1.5 text-sm font-medium">
                  {t.addEmails}
                  <Textarea
                    onChange={(event) => setEmailsText(event.target.value)}
                    rows={4}
                    value={emailsText}
                  />
                </label>
                <Button
                  disabled={
                    !compatibility.canEdit || adding || !emailsText.trim()
                  }
                  onClick={() => void addMembers()}
                >
                  <UserPlus className="size-4" />
                  {t.addMembers}
                </Button>
                {loadingMembers ? (
                  <LoadingState label={t.loadingMembers} />
                ) : members.length ? (
                  <ul className="grid gap-2">
                    {members.map((member) => (
                      <li
                        className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
                        key={member.id}
                      >
                        <span>{member.email}</span>
                        <Button
                          disabled={!compatibility.canEdit}
                          onClick={() => void removeMember(member.email)}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          {t.remove}
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState message={t.noMembers} />
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </section>
    </div>
  );
}

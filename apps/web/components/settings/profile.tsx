"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ActionButton, Avatar, ErrorState, Loading, Section, Surface } from "@/components/app/ui";
import { Input } from "@/components/motion/input";
import { api } from "@/lib/api";
import { localTimezone } from "@/lib/format";
import type { Me } from "@/lib/types";
import { useMe } from "@/lib/workspace";

const isValidZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

export function ProfilePanel() {
  const me = useMe();
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [tz, setTz] = useState("");

  useEffect(() => {
    if (me.data) {
      setName(me.data.displayName ?? me.data.name);
      setTz(me.data.timezone);
    }
  }, [me.data]);

  if (me.isError) return <ErrorState error={me.error} onRetry={() => me.refetch()} />;
  if (!me.data) return <Loading />;

  const device = localTimezone();
  const tzError = tz && !isValidZone(tz) ? "Use an IANA name, like Asia/Kolkata." : undefined;
  const dirty = name !== (me.data.displayName ?? me.data.name) || tz !== me.data.timezone;

  return (
    <div className="max-w-xl">
      <Section>
        <Surface className="flex items-center gap-4 p-5">
          <Avatar name={me.data.displayName ?? me.data.name} src={me.data.avatarUrl} size={44} />
          <div className="min-w-0">
            <p className="font-medium text-foreground">{me.data.displayName ?? me.data.name}</p>
            <p className="truncate text-sm text-muted-foreground">
              {me.data.email}
              {me.data.emailVerified ? "" : " · not verified"}
            </p>
          </div>
        </Surface>
      </Section>
      <Section title="Profile" description="How DevTrack shows you, and the clock it counts your days by.">
        <form
          className="flex flex-col gap-1"
          onSubmit={(e) => e.preventDefault()}
        >
          <Input label="Display name" value={name} onChange={setName} reserveErrorLine />
          <Input
            label="Timezone"
            value={tz}
            onChange={setTz}
            error={tzError}
            reserveErrorLine
            rightIcon={
              tz !== device ? (
                <button type="button" onClick={() => setTz(device)} className="pointer-events-auto whitespace-nowrap text-xs font-medium text-foreground">
                  Use {device}
                </button>
              ) : undefined
            }
          />
          <p className="-mt-1 px-1 pb-4 text-xs text-muted-foreground">Activity days, the heatmap and journal periods use this timezone.</p>
          <div>
            <ActionButton
              disabled={!dirty || Boolean(tzError) || !name.trim()}
              loadingText="Saving"
              successText="Saved"
              onAction={async () => {
                const updated = await api.patch<Me>("/me", { displayName: name.trim(), timezone: tz });
                qc.setQueryData(["me"], updated);
                await qc.invalidateQueries({ queryKey: ["ws"] });
              }}
            >
              Save changes
            </ActionButton>
          </div>
        </form>
      </Section>
    </div>
  );
}

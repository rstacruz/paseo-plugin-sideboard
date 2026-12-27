import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { useSubscription } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Text } from "react-native";
import { artifactsWatch } from "../shared/contract";

const WATCH_INPUT = {};

export function ArtifactsSidebarItem({ theme, currentScreen, openScreen }: PluginSidebarItemProps) {
  const active = currentScreen?.screenId === "artifacts";
  const [count, setCount] = useState<number | null>(null);

  useSubscription(artifactsWatch, WATCH_INPUT, (event) => {
    setCount(event.entries.filter((entry) => entry.archivedAt === null).length);
  });

  return (
    <SidebarRow
      icon="Bookmark"
      label="Artifacts"
      active={active}
      onPress={() => openScreen({ screenId: "artifacts" })}
      trailing={
        count !== null && count > 0 ? (
          <Text
            accessibilityLabel={`${count} active ${count === 1 ? "artifact" : "artifacts"}`}
            style={{
              color: theme.colors.foregroundMuted,
              fontSize: 11,
              lineHeight: 16,
              fontVariant: ["tabular-nums"],
            }}
          >
            {count}
          </Text>
        ) : undefined
      }
    />
  );
}

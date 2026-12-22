import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { DiscordLink, RepositoryLink } from "./repository-link";
import { SidebarFrame } from "./sidebar-frame";

afterEach(() => {
  document.cookie = "dossier_sidebar=; max-age=0; path=/";
});

function renderLinks(initialCollapsed = false) {
  render(
    <SidebarFrame initialCollapsed={initialCollapsed} brand={<span>Dossier</span>}>
      <DiscordLink />
      <RepositoryLink />
    </SidebarFrame>,
  );
  return {
    discord: screen.getByRole("link", { name: "Join us on Discord (opens in a new tab)" }),
    repository: screen.getByRole("link", { name: "Star on GitHub (opens in a new tab)" }),
  };
}

describe("DiscordLink and RepositoryLink", () => {
  it("open the Discord invite and the repository in a new tab", () => {
    const { discord, repository } = renderLinks();
    expect(discord).toHaveAttribute("href", "https://discord.gg/4pfxADVSf9");
    expect(repository).toHaveAttribute("href", "https://github.com/AienTech/dossier");
    for (const link of [discord, repository]) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
      expect(link).not.toHaveAttribute("title");
    }
  });

  it("keep their names and get a tooltip while the sidebar is collapsed", () => {
    const { discord, repository } = renderLinks(true);
    expect(discord).toHaveAttribute("title", "Join us on Discord");
    expect(repository).toHaveAttribute("title", "Star on GitHub");
  });
});

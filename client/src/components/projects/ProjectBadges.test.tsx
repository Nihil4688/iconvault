// Tests for the coloured visibility and type badges: each kind has its own colour and always its words.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PurposeBadge, VisibilityBadge } from "./ProjectBadges";

describe("VisibilityBadge", () => {
  it("shows Private and Sync Community in different colours", () => {
    const { rerender } = render(<VisibilityBadge visibility="private" />);
    expect(screen.getByText("Private").className).toContain("blue");
    rerender(<VisibilityBadge visibility="organization" />);
    expect(screen.getByText("Sync Community").className).toContain("emerald");
  });
});

describe("PurposeBadge", () => {
  it("names the type", () => {
    const { rerender } = render(<PurposeBadge purpose="font" />);
    expect(screen.getByText("Font")).toBeInTheDocument();
    rerender(<PurposeBadge purpose="sprite" />);
    expect(screen.getByText("SVG Sprite")).toBeInTheDocument();
  });
});

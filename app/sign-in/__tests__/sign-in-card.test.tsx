import { expect, test } from "bun:test";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/components/__tests__/render-with-providers";
import { SignInCard } from "../sign-in-card";

test("the box for product updates is empty until somebody ticks it", async () => {
  const user = userEvent.setup();
  renderWithProviders(<SignInCard devAuthEnabled={false} showUpdatesCheckbox />);
  const box = screen.getByRole("checkbox", { name: "Receive product updates from us" });

  expect(box).not.toBeChecked();
  await user.click(box);
  expect(box).toBeChecked();
});

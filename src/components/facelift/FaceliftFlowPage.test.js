import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import FaceliftFlowPage from "./FaceliftFlowPage";
import FaceliftSection from "./FaceliftSection";
import { FACELIFT_SECTION_LABELS, FACELIFT_SERVICES } from "./faceliftContent";

describe("facelift preview on phones", () => {
  test("stacks every section in one native scroller with no snap shell", () => {
    const { container } = render(
      <FaceliftFlowPage renderSection={(index, isActive) => (
        <p data-active={isActive ? "true" : "false"}>{FACELIFT_SECTION_LABELS[index]}</p>
      )} />,
    );
    const page = container.querySelector(".fl-flowpage");
    expect(page).toBeInTheDocument();
    expect(container.querySelectorAll(".fl-flowpage__section")).toHaveLength(FACELIFT_SECTION_LABELS.length);
    expect(container.querySelector(".sections-content")).toBeNull();
    FACELIFT_SECTION_LABELS.forEach((label) => expect(screen.getByText(label)).toBeInTheDocument());
  });

  test("keeps the section-dot contract for NavMenu and goToFaceliftSection, out of the tab order", () => {
    const { container } = render(<FaceliftFlowPage renderSection={() => <p>section</p>} />);
    const dots = container.querySelectorAll(".section-dot");
    expect(dots).toHaveLength(FACELIFT_SECTION_LABELS.length);
    expect(dots[0]).toHaveClass("active");
    dots.forEach((dot) => expect(dot).toHaveAttribute("tabindex", "-1"));
    expect(container.querySelector(".fl-flowpage__dots")).toHaveAttribute("aria-hidden", "true");
    const page = container.querySelector(".fl-flowpage");
    page.scrollTo = jest.fn();
    fireEvent.click(dots[FACELIFT_SECTION_LABELS.length - 1]);
    expect(page.scrollTo).toHaveBeenCalled();
  });

  test("marks the page as scrolled so the scrim appears under the nav", () => {
    jest.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => { cb(); return 1; });
    const { container } = render(<FaceliftFlowPage renderSection={() => <p>section</p>} />);
    const page = container.querySelector(".fl-flowpage");
    expect(page).toHaveAttribute("data-scrolled", "false");
    act(() => {
      page.scrollTop = 120;
      fireEvent.scroll(page);
    });
    expect(page).toHaveAttribute("data-scrolled", "true");
    window.requestAnimationFrame.mockRestore();
  });

  test("simple services have no avatar, no field and nothing animated or interactive", () => {
    FACELIFT_SERVICES.forEach((service, index) => {
      const { container, unmount } = render(<FaceliftSection kind="service" serviceIndex={index} isActive simple />);
      expect(container.querySelector(".fl-visual")).toBeNull();
      expect(container.querySelector(".fl-porthole__field, .fl-porthole__fallback")).toBeNull();
      expect(container.querySelector(".fl-simple")).toBeInTheDocument();
      expect(container.querySelector(".fl-simple button")).toBeNull();
      unmount();
    });
  });

  test("the simple hero shows a static mark", () => {
    const { container } = render(<FaceliftSection kind="hero" isActive simple />);
    expect(container.querySelector(".fl-static-mark")).toBeInTheDocument();
  });
});

import {
  PUBLIC_LINKS,
  SITE_AUDIENCES,
  getSiteCopy,
} from "./siteCopy";
import routeMetadata from "./routeMetadata.json";

describe("dual-audience public copy", () => {
  test("keeps business and engineering journeys distinct", () => {
    const business = getSiteCopy(SITE_AUDIENCES.BUSINESS);
    const engineering = getSiteCopy(SITE_AUDIENCES.ENGINEERING);

    expect(business.bio.title).toBe("Technology built around the business.");
    expect(engineering.bio.title).toBe("Hands-on engineering leadership.");
    expect(business.services.title).not.toBe(engineering.services.title);
    expect(business.contact.heading).not.toBe(engineering.contact.heading);
  });

  test("fails closed to business copy for unknown audiences", () => {
    expect(getSiteCopy("unknown")).toBe(
      getSiteCopy(SITE_AUDIENCES.BUSINESS),
    );
  });

  test("publishes the approved live storefront link", () => {
    expect(PUBLIC_LINKS.liveStorefront).toEqual({
      label: "Open live storefront",
      href: "https://shop.dyconcretepumps.com",
    });

    [SITE_AUDIENCES.BUSINESS, SITE_AUDIENCES.ENGINEERING].forEach(
      (audience) => {
        const commerce = getSiteCopy(audience).services.cards.find(
          (card) => card.id === "ecommerce",
        );
        expect(commerce.liveLink).toEqual(PUBLIC_LINKS.liveStorefront);
      },
    );
  });

  test("keeps AI copy inside source-of-truth and review boundaries", () => {
    const allCopy = JSON.stringify({
      business: getSiteCopy(SITE_AUDIENCES.BUSINESS),
      engineering: getSiteCopy(SITE_AUDIENCES.ENGINEERING),
    });

    expect(allCopy).toMatch(/source-of-truth/);
    expect(allCopy).toMatch(/review/i);
    expect(allCopy).toMatch(/failure/i);
  });

  test("avoids private phone data, unverified scale claims, and em dashes", () => {
    const allCopy = JSON.stringify({
      siteCopy: {
        business: getSiteCopy(SITE_AUDIENCES.BUSINESS),
        engineering: getSiteCopy(SITE_AUDIENCES.ENGINEERING),
      },
      routeMetadata,
    });

    expect(allCopy).not.toMatch(/236[\s-]?882[\s-]?2411/);
    expect(allCopy).not.toMatch(/10,?000/);
    expect(allCopy).not.toContain("\u2014");
  });

  test("defines static metadata for every public route and the unlisted invoice utility", () => {
    expect(Object.keys(routeMetadata).sort()).toEqual(
      ["calendar", "ditherCanvas", "engineering", "game", "home", "homepagePreview", "invoiceGenerator", "login", "logout", "orb", "popcan", "root", "work"].sort(),
    );

    Object.values(routeMetadata).forEach((metadata) => {
      expect(metadata.title).toBeTruthy();
      expect(metadata.description).toBeTruthy();
      expect(metadata.canonical).toMatch(/^https:\/\/popular-consulting\.com/);
      if (["/calendar", "/home", "/homepagepreview", "/invoice-generator", "/login", "/logout"].includes(metadata.path)) {
        expect(metadata.robots).toBe("noindex,nofollow,noarchive");
      } else {
        expect(metadata.robots).toMatch(/^(index|noindex),follow$/);
      }
    });
  });
});

test("visitors' consulting navigation leaves out the hiring and studio pages, the owner keeps them", () => {
  const { links, signedInLinks } = getSiteCopy(SITE_AUDIENCES.BUSINESS).navigation;
  expect(links.map((link) => link.label)).toEqual(["About", "Services", "Work", "Contact"]);
  expect(links.some((link) => ["/engineering", "/popcan"].includes(link.href))).toBe(false);
  expect(signedInLinks.map((link) => link.href).filter(Boolean)).toEqual(["/work", "/engineering"]);
});

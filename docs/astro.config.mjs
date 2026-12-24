// @ts-check
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";

const repo = "https://github.com/AliBakhshandeh/pulsewharf";

export default defineConfig({
  site: "https://alibakhshandeh.github.io",
  base: "/pulsewharf",
  integrations: [
    starlight({
      title: "pulsewharf",
      description: "Finds why a web page is slow and how to fix it, in any framework or none.",
      logo: { src: "./src/assets/logo.svg" },
      favicon: "/favicon.svg",
      social: [{ icon: "github", label: "GitHub", href: repo }],
      editLink: { baseUrl: `${repo}/edit/main/docs/` },
      lastUpdated: true,
      customCss: ["./src/styles/custom.css"],
      sidebar: [
        { label: "Start here", items: [{ autogenerate: { directory: "start" } }] },
        { label: "Guides", items: [{ autogenerate: { directory: "guides" } }] },
        { label: "Reference", items: [{ autogenerate: { directory: "reference" } }] },
        { label: "Decisions", collapsed: true, items: [{ autogenerate: { directory: "decisions" } }] },
        {
          label: "Project",
          items: [
            { label: "Changelog", link: `${repo}/blob/main/CHANGELOG.md`, attrs: { target: "_blank" } },
            { label: "Contributing", link: `${repo}/blob/main/CONTRIBUTING.md`, attrs: { target: "_blank" } },
          ],
        },
      ],
    }),
  ],
});

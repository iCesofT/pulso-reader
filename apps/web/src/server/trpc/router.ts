import { router } from "./trpc";
import { healthRouter } from "./routers/health";
import { categoriesRouter } from "./routers/categories";
import { feedsRouter } from "./routers/feeds";
import { articlesRouter } from "./routers/articles";
import { bookmarksRouter } from "./routers/bookmarks";
import { searchRouter } from "./routers/search";
import { settingsRouter } from "./routers/settings";
import { languagesRouter } from "./routers/languages";

export const appRouter = router({
  health: healthRouter,
  categories: categoriesRouter,
  feeds: feedsRouter,
  articles: articlesRouter,
  bookmarks: bookmarksRouter,
  search: searchRouter,
  settings: settingsRouter,
  languages: languagesRouter,
});

export type AppRouter = typeof appRouter;

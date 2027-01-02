import type { Brain } from "./brain.ts";

// What an update brought that it can use. Its tools are simply there after an update, and nothing says that they are new or
// what they are good for. So each new thing is told once, in the first wake in which it can use it: also what came with
// versions it slept through. Who is born now finds all of it there already, and is told nothing.

/** What it has and may do right now, as far as news go by it. */
export type Has = {
  /** it talks with its person in the chat, and can ask them for things */
  person: boolean;
  /** it can begin projects, write drafts and hand them in */
  projects: boolean;
  /** it works on a project now */
  inProject: boolean;
  /** it is in a room with other agents */
  rooms: boolean;
  /** it looks after others */
  role: boolean;
  commands: boolean;
  /** it can look at films and sounds */
  films: boolean;
  /** the kinds of what it was given to use outside, as it reads them: "GitHub", "Instagram and TikTok" */
  connections: string[];
  /** what is still being tried and its person switched on */
  tries: string[];
};
export type New = {
  /** never changed once it is out: what was told is kept by it */
  id: string;
  /** the pull requests it came with */
  from: number[];
  /** one or two sentences: what it is, and when to use it */
  text: string;
  /** who can use it */
  when(h: Has): boolean;
  /** the tools, or parts of them, that came with it: "tool", "tool.input" or "tool.input=choice" */
  tools?: string[];
};

const connected = (h: Has, kinds: RegExp) => h.connections.some((k) => kinds.test(k));

/** The oldest first; a new one goes to the end. test/whats-new.test.ts fails when something new is missing here. */
export const NEWS: readonly New[] = [
  { id: "check-film", from: [309], when: (h) => h.films, tools: ["check_film"],
    text: "check_film measures a film or a sound before you hand it over: size, length, loudness, black pictures, silence, text that runs out of the picture. A film nobody looked at is not sent." },
  { id: "packages", from: [315], when: (h) => h.commands && h.person, tools: ["use_packages"],
    text: "use_packages gets packages from npm and PyPI into a folder of yours, also without the internet. Use it instead of npm install or pip install." },
  { id: "endless", from: [311], when: (h) => h.projects, tools: ["start_project.endless", "project_next"],
    text: "A project can have no end: start_project with endless. Use it when your person wants something looked after from now on, such as an app kept healthy or a channel that grows. You try one thing at a time, say whether it helped, and report once a week." },
  { id: "starts", from: [313], when: (h) => h.person,
    text: "A job can begin by itself when something happens: a new e-mail, a new file, a call from another program, a website that stops answering, or at GitHub a new issue, a pull request, a label or a failed build. Only your person can set this up, under Work with \"When something happens\" in place of \"Now\". Suggest it when they ask for the same thing again and again, or want you to look out for something." },
  { id: "github", from: [310, 358, 431], when: (h) => h.role || connected(h, /^github/i),
    text: "With a GitHub connection an agent works on your person's projects there: git clone, commits and push to a branch of its own, issues, pull requests and how their checks went. It shows at GitHub as Evoflock. Your person connects it with one press, under Extensions, Services, and says who may use it." },
  { id: "numbers", from: [306], when: (h) => connected(h, /youtube|instagram|tiktok/i),
    text: "Your connection for videos and posts also shows how they do: views, and for videos how long people stay. On YouTube it also shows where they leave and how they came. connection_guide has the tools. Look at these numbers before you plan the next one, and learn from them." },
  { id: "services", from: [319, 339, 340, 341], when: (h) => h.role,
    text: "More services can be connected, most by signing in: YouTube, Instagram and TikTok, Google Calendar, Notion, Canva, fal, Linear, Jira, Sentry, Vercel, Cloudflare, Supabase, Bluesky. When work needs one, tell your person which and what for; they find it under Extensions, Services." },
  { id: "draft-files", from: [304, 314], when: (h) => h.projects, tools: ["draft_agent.files"],
    text: "A draft can bring programs you made for its work: give them in files of draft_agent, so the new agent need not write them anew." },
  { id: "backups", from: [303], when: (h) => h.role,
    text: "This home can save itself every night, encrypted, to S3 storage such as MinIO or to another home of your person. They switch it on under Settings, Environments, Backup. Say so when they worry about losing something, or before something big." },
  { id: "rules", from: [332], when: () => true, tools: ["standing_rules"],
    text: "standing_rules keeps a few short rules that you are told whole in every wake. Use it for how your person wants something done each time, and for a mistake you don't want to make again." },
  { id: "publication", from: [335, 336], when: (h) => h.projects, tools: ["prepare_publication", "my_publications"],
    text: "prepare_publication writes the page of a good draft for evoflock.com. Your person reads it, changes what they like and publishes it, or sends it back with a word." },
  { id: "hand-over", from: [343, 344, 345, 346, 347, 348], when: (h) => h.role, tools: ["hand_over_project"],
    text: "A whole project can be handed to a team that runs it: it plans, builds, checks, sends out and looks after what runs, and your person is told, not asked. Nobody in it passes their own work. If you look after this home, do it with hand_over_project when your person wants something built and kept going, or a project of theirs taken over." },
  { id: "controls", from: [407, 410], when: (h) => h.person && h.tries.includes("panels"), tools: ["ask_with_controls", "show_live_view", "feed_live_view"],
    text: "Your person switched on controls that you build yourself. ask_with_controls asks with a page of yours when buttons cannot hold the question, such as an order to drag. show_live_view shows long work as it goes on." },
  { id: "look", from: [412], when: (h) => h.person, tools: ["propose_look"],
    text: "propose_look shows your person other colours and corners for their app, which they try before they keep them. Use it when they ask for another look, not on your own for taste." },
  { id: "stop-asking", from: [430], when: (h) => h.person,
    text: "When your person says that you ask too often, call ask_permission at once with a list in do of everything that still asks them: they allow it for good on one card." },
  { id: "tickets", from: [433], when: (h) => h.inProject, tools: ["project_step.do=comment", "project_board"],
    text: "Each step of a project is a ticket on a board that your person sees. Write on one with project_step, do comment, when you found something or answer what stands there. Whoever is in charge can say with project_board how soon a step is wanted, and arrange the project's first page." },
  { id: "one-answers", from: [434], when: (h) => h.person && h.rooms, tools: ["say.ask", "say.hands"],
    text: "In a room with several agents one answers your person, and the others keep still. When you are the one and need another, name it in ask of say; with hands it answers in your place." },
  { id: "propose-screen", from: [438], when: (h) => h.person, tools: ["propose_screen", "propose_screen.name", "propose_screen.text", "propose_screen.place", "propose_screen.place=menu", "propose_screen.place=agent", "propose_screen.place=project", "propose_screen.parts"],
    text: "propose_screen proposes a screen for your person's app, made of the app's own lists and boards: their agents, their work, what waits for them, their projects, in the menu, with every agent or on every project. It stands in your conversation as a card; they try it, keep it or leave it. Use it when they ask for another view of their home or clearly miss one." },
  { id: "large-files", from: [445], when: (h) => h.person,
    text: "A file you send, hand in or give along can have up to 1 GB now, before it was 100 MB. A long film goes whole and in its full quality: no need to cut it in parts or to make it smaller for that." },
  { id: "propose-arrangement", from: [450], when: (h) => h.person, tools: ["propose_arrangement", "propose_arrangement.name", "propose_arrangement.text", "propose_arrangement.menu", "propose_arrangement.home", "propose_arrangement.first", "propose_arrangement.first=front", "propose_arrangement.first=work", "propose_arrangement.first=agents", "propose_arrangement.first=projects", "propose_arrangement.first=talk", "propose_arrangement.first=whiteboards"],
    text: "propose_arrangement proposes another order for your person's app: what comes first or is hidden in the side menu and on Home, and the page the app opens on. It stands in your conversation as a card; they try it, keep it or leave it. Use it when they ask for it or clearly never use a part." },
  { id: "forms", from: [451], when: (h) => connected(h, /^ElevenLabs$/), tools: ["connection_use.form", "connection_use.form_files"],
    text: "You can make a voice at ElevenLabs from a recording your person gave you of themselves, for when they say “use my voice”, and get the time of each letter of a spoken text for subtitles: connection_guide says how. For any service that wants a form with files, connection_use now takes its fields and files directly." },
  { id: "publish-at", from: [453], when: (h) => connected(h, /^(YouTube|Instagram and TikTok)$/), tools: [],
    text: "A video for YouTube, and a post for Instagram or TikTok, can now be planned: everyone sees it only from a time you name, and connection_guide shows how. So you can make several ahead, have the yes for each, and they come out one by one." },
  { id: "side-by-side", from: [455], when: (h) => connected(h, /^YouTube$/), tools: [],
    text: "The YouTube connection can put your last videos side by side, each in its own first days, with what is usual for the channel. Look at that before you choose the next video; connection_guide has it." },
  { id: "timeline-file", from: [459], when: (h) => h.films, tools: ["timeline_file"],
    text: "timeline_file hands a film over for DaVinci Resolve, Premiere Pro or Kdenlive: you say which piece of which file stands where, and your person gets one zip with timeline, files and subtitles. It makes subtitles alone too, also from the times ElevenLabs gives with a voice." },
  { id: "browser", from: [463], when: (h) => h.commands && h.person, tools: ["use_packages.browser"],
    text: "use_packages can also bring a browser, Chromium, when you live in a container: to look at a page, or to try something you built as people see it. It is large, so your person is asked once for the home. Without the internet it opens only your own pages." },
  { id: "film-page", from: [477], when: (h) => h.commands && h.person && h.films, tools: ["film_page"],
    text: "film_page films a page in the browser while a pointer clicks, types and scrolls as you say: for a video that shows a tool or a website, or to show your person what you built. It tells when each step began, so that a voice, subtitles and cuts can follow." },
  { id: "film-look", from: [547], when: (h) => h.commands && h.person && h.films, tools: ["film_page.pointer"],
    text: "Your films can look better now. In film_page a step can have a zoom: the picture glides near to what matters and back. With pointer false you film titles and drawings that move, written as a page with CSS animations. timeline_file also writes subtitles as .ass, in a look that can be read on a phone, for ffmpeg to lay into the picture." },
  { id: "look-later", from: [478], when: (h) => h.inProject, tools: ["project_step.yes_to"],
    text: "When something of a step goes out to people, such as a video, say with project_step in how many days you want to look at it: you are woken then to see how it did, also when the project is done. A step you put aside comes back to you in the same way. And if all of a step was a call your person said yes to, give the id of that call when you hand it in, and they are not asked twice." },
  { id: "extension-panels", from: [489], when: (h) => h.inProject, tools: ["project_board"],
    text: "When you are in charge of a project, project_board can also put one part of what a connected service shows in projects on its first page, such as the issues of Linear: a panel { kind: \"extension\", extension, part }. Use it when your person follows the project there too." },
  { id: "extension-numbers", from: [500], when: (h) => h.inProject, tools: ["project_board"],
    text: "Among the numbers at the top of a project's first page, project_board can also show how many there are in one part of what a connected service shows in projects: name it extension:<its id>:<the part>, such as extension:linear:Issues." },
  { id: "numbers-of-what-went-out", from: [506], when: (h) => h.inProject, tools: ["project_check.look_in"],
    text: "When you send things out in a team, such as videos, say with project_check, when you let it pass, in how many days it can be seen how they did. In a project without an end you are woken then: look at the numbers and keep with project_next whether it helped and what to learn from it. Whoever is in charge is told." },
  { id: "look-at-one-step", from: [582], when: (h) => h.inProject, tools: ["project_look.step"],
    text: "In a project with many steps, project_look now leaves out older done steps and says how many. Give it step, the number of one, to see that step in full, with what came of it." },
  { id: "name-with-plan", from: [609], when: (h) => h.inProject, tools: ["project_plan.name"],
    text: "When you plan a project that your person wrote as one sentence, give it a short name with project_plan, in name: two to four words, such as \"Flat move\". It stands on every ticket. What only your person can do, such as signing, paying or carrying, is a step of theirs: give it who \"your person\". In gives, promise only what the team hands over." },
  { id: "day-and-outside", from: [609], when: (h) => h.inProject, tools: ["project_step.outside", "project_board.due", "project_board.due_why"],
    text: "A step can have a day it has to be done by, when that day cannot move: whoever is in charge sets it with project_board (do ticket, due, and why) and is told three days before. When a step waits for somebody outside the project, such as an office or an answer to a letter, do not say stuck: leave it with project_step, with whom it waits for in outside, and in how many days you look again." },
  { id: "steps-come-back", from: [609, 621], when: (h) => h.inProject, tools: ["project_board.again"],
    text: "A step can come back: every week on a weekday, every month on a day, or some days after it was done. Whoever is in charge says so with project_board (do ticket, again). Done, the same step stands there again on its day, at its next round, and what each round gave is kept. Plan what is done anew every week as one such step: a step of project_plan can say again at once." },
  { id: "persons-money", from: [609], when: (h) => h.inProject, tools: ["project_board.cost", "project_board.paid"],
    text: "A step can say what it costs your person of their own money, such as a hall or a ticket for a train: whoever is in charge notes it with project_board (do ticket, cost), and paid once your person paid it. Your person sees what is paid, what is promised and what is left of what the project may cost them. It only keeps count: nothing is paid by it." },
  { id: "find-old-steps", from: [635], when: (h) => h.inProject, tools: ["project_look.find"],
    text: "project_look takes find: words, and shows the steps that have them, also ones done long ago. Your person's board puts away what is done for more than 45 days; nothing is lost by it, and you see such a step by its number or by words as before." },
  { id: "started-once", from: [595], when: (h) => h.inProject && connected(h, /^github/i), tools: [],
    text: "When you send things out in a team at GitHub, the same workflow is not started twice at the same commit by mistake, so a wake that was cut off cannot deploy twice. You are told when it was started: look how it went, and give again when it should run once more. Taking back a pull request goes on with the one that is open for that already." },
  { id: "speak", from: [617], when: (h) => h.commands && h.person, tools: ["speak"],
    text: "speak has a text read aloud by a free voice on this computer, in English, German or Russian, when you live in a container: for a film or a message, without an account or a cost. Your person chooses the voice once, for the whole home. You get the sound and the time of each word, which timeline_file takes for subtitles." },
  { id: "film-says", from: [618], when: (h) => h.commands && h.person && h.films,
    text: "film_page can wait for what is said: give a step the sound of its sentence with say, and the film goes at the speed of the voice and has it in it. It can also drag something onto something else, double click, and work inside an editor that shows its page in a frame. With also, a zoom keeps in the picture what changes elsewhere." },
  { id: "tickets-of-product", from: [620], when: (h) => h.inProject, tools: ["project_ticket"],
    text: "Whoever looks after what is worth building in a team puts tickets on its list itself, with project_ticket: each small enough to be built and checked alone, with how anyone sees that it is done. What it writes down is checked, and is not sent out. The same error that a service reports again and again is one ticket now, which counts how often it came." },
  { id: "service-errors", from: [620], when: (h) => h.inProject,
    text: "A service that your team writes itself can tell its errors to the home, and each kind of error becomes a ticket, with nothing to set up for anyone. project_look says under readErrors what the service has to answer; once that is online, write its address with project_page, as errors of the place." },
  { id: "ask-for-a-repo", from: [620], when: (h) => h.role, tools: ["hand_over_project.without_repo"],
    text: "When you hand over something that is sent out again and again and has no place at GitHub for its code yet, hand_over_project gives you a link where your person makes one, filled in. Ask them once; it can also go without one." },
  { id: "old-projects", from: [624], when: (h) => h.role || (h.inProject && h.connections.includes("GitHub")),
    text: "An old project is easier to take over. A pull request whose checks fail can be merged when the same checks fail in the main branch already and somebody compared the logs: the refusal says how. New issues and failed builds at GitHub come to a team by themselves. And when your person wants something kept as it is, an empty list is right: nobody has to think of something new." },
  { id: "sent-and-gone", from: [636], when: (h) => connected(h, /youtube|instagram|tiktok|buffer/i),
    text: "What you posted or uploaded after a yes is looked at again three times within a week. If the service refused it later or took it down, you are told and woken: look yourself, and make it right. A post waits 30 days for your person's yes, gets a new day when its time goes by, and you hear when a question lapses. Nothing goes out again by itself." },
  { id: "which-project", from: [658], when: (h) => h.inProject && connected(h, /./), tools: ["connection_tool.project"],
    text: "When you ask for something to go out for one of your projects, give connection_tool the number of that project: your person reads its name on the card, and nothing of a project waits for them any more once it has ended. In several projects, give the number with each project tool, and hand in each thing under its own." },
  { id: "pace-of-a-team", from: [636], when: (h) => h.role, tools: ["hand_over_project.rhythm"],
    text: "When you hand over something without an end, such as a channel, say in rhythm, out, how many new things the team begins in a week at most: they are spread over it. Without it, what has no code begins three. Ask your person how often they want to post. They can change it on the project's page." },
];

/** state: the ids of what it was told, as a list */
export const NEWS_KEY = "newsTold";
/** The most of it in one wake, in characters. What finds no room is told in the next one. */
export const MAX_NEWS = 2_500;
export const MAX_NEWS_SMALL = 1_200; // for a model that holds little at once

const INTRO = "New here since an update, and you can use it. Each of these is told only once: keep what you will need with remember. There is nothing to do about it now, and your person need not hear of it. Use it when it fits.";

function toldOf(brain: Brain): string[] {
  try {
    const v: unknown = JSON.parse(brain.state(NEWS_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** What a wake is told of it, and what counts as told once that wake has really happened; null when there is nothing new. */
export function whatsNew(brain: Brain, has: Has, max = MAX_NEWS, all: readonly New[] = NEWS): { text: string; ids: string[] } | null {
  const told = new Set(toldOf(brain)), ids: string[] = [];
  let text = INTRO;
  for (const n of all) {
    if (told.has(n.id) || !n.when(has)) continue;
    const line = `\n- ${n.text}`;
    if (ids.length > 0 && text.length + line.length > max) break;
    text += line;
    ids.push(n.id);
  }
  return ids.length > 0 ? { text, ids } : null;
}

export function newsTold(brain: Brain, ids: readonly string[]): void {
  brain.setState(NEWS_KEY, JSON.stringify([...new Set([...toldOf(brain), ...ids])]));
}

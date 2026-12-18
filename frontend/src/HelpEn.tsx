// The help in English, topic by topic. Help.tsx has the same topics in Chinese, and a test keeps the two matched,
// laid out the same way: what it is for, the pitfall if there is one, then the reference in one <dl>.

import type { ReactNode } from 'react'

/** One topic in one language: its name in the list, its title when that is unclear, its screenshot's text and its body. */
export interface HelpTopic { label: string; title?: string; alt: string; body: ReactNode }

export const HELP_EN: Record<string, HelpTopic> = {
  start: {
    label: 'Quick start',
    alt: 'Two companies and the airport on the island; at the top right, the new company, edit map, language, help and profile buttons',
    body: (
      <>
        <p>Team Work treats each project as a company, in a building on the island. The company's employees are AI agents: you tell them what to do in a chat, and they work right in the project folder.</p>
        <ol>
          <li>In Airport → Model providers, connect at least one provider, so employees have models to use.</li>
          <li>Press ＋ New company, pick a spot on the map, then fill in the project folder, name and target branch.</li>
          <li>On the company's Employees tab, add employees: pick a blueprint and a model. The blueprints the official source brings are ready to use.</li>
          <li>On the Chats tab, start a new chat and say what to do; to have several employees talk it over, start a group chat.</li>
        </ol>
        <p className="fx-help-pit">Employees change your project folder directly: changes apply at once, with no branch or copy of their own.</p>
        <dl>
          <dt>Something missing</dt><dd>A red stamp above a company's tabs says what to do first; see Company.</dd>
          <dt>Put away</dt><dd>Press Esc or click an empty part of the map to put away an open company, the airport or the help.</dd>
          <dt>Language</dt><dd>Press the globe at the top right.</dd>
          <dt>Profile</dt><dd>Press your face at the top right to see your achievements on this island: the days in use, employee replies, chats, messages you sent, tokens, cost, and the five employees you work with most. Press Edit beside your name to open your character on the left, and pick a hair cut, facial hair, an accessory, a top, what you wear below, shoes and the colour of each, the last swatch for any colour; each change is saved at once. Your name is also what other towers call your island. Your character walks about your own island too, and stays out at night; with your profile open, the camera follows you as the Auto view setting says, and your character goes on walking about by itself until you press WASD or hold down the keys at the bottom left; then you walk it, a little faster than the islanders (hold Shift to run), and once you leave the keys alone for a while it walks about by itself again. With Auto view off you can't walk. At the bottom of your profile, Island landmarks maps the public places the island grows: those grown show a picture and their name, the rest a question mark; point at one, or Tab to it, to see what grows it and how far you are. Press one that has grown to move the camera there, and press it again to follow you once more.</dd>
        </dl>
      </>
    ),
  },
  map: {
    label: 'Map',
    alt: 'Editing the map: a dashed plot follows the cursor for the selected company',
    body: (
      <>
        <p>Each building on the island is a company, and you decide where it goes. Use ＋ New company to build one, and Edit map to move one elsewhere.</p>
        <dl>
          <dt>Move the view</dt><dd>Drag the map, or use WASD or the arrow keys (hold Shift to go faster). Scroll to zoom: in toward the cursor, out from the middle of the screen.</dd>
          <dt>Pick a spot</dt><dd>A dashed frame follows the cursor and can go on land or sea. The whole plot must fit within the current land expanded by 32 cells, without overlapping other companies or the airport; the frame turns red when it cannot, and clicking there shows why in the tip. A white grid over a light tint marks where plots can go, and the translucent green area is the land that would grow.</dd>
          <dt>Look</dt><dd>Once placed, you see a preview of the building. Its look is random, and the die picks another.</dd>
          <dt>Move a company</dt><dd>Press Edit map, click a company to select it, then click a new spot to move it; click the same company again to deselect it. The island’s landmarks, such as the park and the hill, and the HR agency move the same way; while editing, each landmark shows a name tag, and clicking the tag or its ground selects it. Press Done or Esc to finish. The airport cannot move.</dd>
          <dt>Follow someone</dt><dd>Leave the main screen alone for a while, with no click, drag, scroll, key or mouse move, and the camera picks someone at random and follows them: map people only by default. Set Idle camera follow target to All people to include employees in their offices (the building opens up and their name shows). Buildings in the way open up too. Click, drag, scroll, press any key or move the mouse to stop (a slight nudge, or passing over the window from another app, does not count), and the view goes back to where it was; clicking a building, the airport or a button opens it straight away too. Each time it picks someone new. Choose how long it waits under Follow someone when idle in the settings (15 seconds to start with, or off); with People on the map off, Map people only does not follow anyone, while All people follows only employees.</dd>
          <dt>After disbanding or moving</dt><dd>Land grown only for that company turns back into sea. Land other companies or the airport still use stays.</dd>
        </dl>
      </>
    ),
  },
  tower: {
    label: 'Control Tower',
    alt: 'The open control tower: Add a friend island at the top, then the friend islands, each with its face, status and Go',
    body: (
      <>
        <p>The control tower pairs two islands, each a computer running Team Work. Once paired, you can Go from your island to the other and work its companies, employees, chats and terminals directly. The work runs on that computer, with its model providers, blueprints and settings, and goes on when you close the app.</p>
        <p className="fx-help-pit">The island being worked must keep Team Work open: when it closes, nobody can reach it, and the work on it stops too.</p>
        <dl>
          <dt>Add a friend island</dt><dd>Press Add a friend island: the sheet that opens on the left makes this island’s pairing code at once, to copy to the other island; or paste the other island’s code below and press Add. It is done once the island that got the request presses Agree. A code lasts 10 minutes, and closing the sheet stops waiting. Once friends, reopening the app or losing the connection never needs pairing again.</dd>
          <dt>Closed, View only, Can operate</dt><dd>Press a friend island’s row: the sheet on the left has Open my island to (its name), for what it may do on yours. Closed keeps it out, View only lets it look, Can operate lets it act too. Right after becoming friends, both islands are on View only. Switching to Closed or removing the friend with the bin at the top right of the sheet shuts the other island out at once. An island blocked before is marked Blocked on its sheet; press Unblock to let it in again. Latest visits, at the bottom of the sheet, lists when it last came to your island, up to ten times, and how long it stayed.</dd>
          <dt>The friend islands</dt><dd>Each row starts with the other side’s face, or a black block with a white question mark until it has one. A friend on your island now says On my island, with when it arrived and how long it has stayed, and is listed first; the company or airport it has open is outlined on the map with its name. A visitor opening a chat does not clear your unread marks, except a friend set to Can operate, reading it in a ghost company on their own island. Your island goes by the name you set in your profile (your face at the top right of the map), and other towers show that name and your figure; only islands on the same link version can go to each other.</dd>
          <dt>Going and coming back</dt><dd>Go first checks that the other island can be worked, then switches to it. The lower left corner always says which island you are working; press Back to my island to return. The control tower on another island opens your own tower.</dd>
          <dt>On another island</dt><dd>Interface settings and the language stay yours. A new company browses the other computer’s folders inside the page. Anything that would open a window on the other computer’s screen (Open in Finder, Open settings folder, browser sign-in) is off.</dd>
          <dt>Versions</dt><dd>When the two islands’ Team Work are not compatible, they cannot pair or go to each other, and the screen says which side to update.</dd>
          <dt>Ghost companies</dt><dd>Click ＋ New company, switch the sheet to A friend’s company, pick a friend island and one of its companies, then a spot: that company now stands on your island, and you open it right there without going over. The work still runs on your friend’s computer with their settings, and the building keeps their look. A ghost company is cool blue with a mast on the roof, and its name tag starts with your friend’s picture. When they only allow View only, the tag shows a lock and you can only look; when their computer can’t be reached, the building turns grey and the mast goes dark. Chats waiting for your reply there count in the number on the Dock. A chat you read in a ghost company stops counting as unread on your side until a new reply comes; when your friend has you set to Can operate, their unread mark clears too, so your own two Macs stay in step. Move it with Edit map; Remove from my island on its Settings tab takes down only your copy, never your friend’s company. Visitors to your island see ghost companies but can’t open them.</dd>
        </dl>
      </>
    ),
  },
  airport: {
    label: 'Airport',
    alt: 'The airport open: the airport on the map and its file on the right',
    body: (
      <>
        <p>The airport holds what all companies share: model providers, blueprints, sources, usage, terminal and settings, each with its own topic under Airport on the left. Click the airport or its name tag on the map to open it, and the view zooms in.</p>
        <p className="fx-help-pit">Blueprints, sources and providers changed here affect every company.</p>
        <dl>
          <dt>Its place</dt><dd>The airport stays where it is, and no company can be built on it.</dd>
          <dt>Which tab opens</dt><dd>Set by Default airport page in Settings.</dd>
        </dl>
      </>
    ),
  },
  company: {
    label: 'Company',
    alt: 'A company open: the cut-away office on the left and the Chats tab of its file on the right',
    body: (
      <>
        <p>A company has one project folder and one target branch. Click the building, its plot or its name tag to open it: on the right is the company file, with Chats, Employees, Memory, Files, Terminal and Settings tabs; on the left is the office, where those with work sit at their desks.</p>
        <p className="fx-help-pit">When something is missing, a red stamp shows above the tabs and the matching add button is disabled; do what the stamp says and it comes back.</p>
        <dl>
          <dt>Stamp: model provider</dt><dd>None, or unavailable: add one, sign in or refresh its models at the airport. Affects chats and employees.</dd>
          <dt>Stamp: employees</dt><dd>The company has none: add one first. Affects chats. If one employee's model stops working you only get a warning, and the others carry on.</dd>
          <dt>Stamp: project folder</dt><dd>Not found: put it back. Affects chats and the terminal.</dd>
          <dt>No git</dt><dd>While this Mac has no git, the whole app stops and greys out under a note. Press Install and install the developer tools in the window Apple opens; the app comes back once they are in.</dd>
          <dt>Company notes</dt><dd>The sticky note pinned to the upper right. Open it to read the notes as Markdown, and click them to edit; they save as you type. They are stored in <code>.team-work/NOTES.md</code> in the project folder, are not committed automatically, and are not given to employees.</dd>
          <dt>Change company</dt><dd>While one is open, other companies keep their name tags; click one to go straight there.</dd>
          <dt>Which tab opens</dt><dd>Set by Default company page and Auto-switch default page in Airport → Settings.</dd>
          <dt>Building</dt><dd>More employees mean a bigger footprint (up to 10×10 cells); a bigger target branch means more floors (up to 10); more replies from its employees in chats (30, 100, 300, 1,000, 3,000) dress it up: a sign, flags, a billboard, neon, and at last an LED screen.</dd>
          <dt>Island landmarks</dt><dd>The island grows public places by itself as you use Team Work. When employees of all companies have replied 100, 1,000 and 10,000 times in chats, a small, then a medium, then a large park; after 7 days in use a hill of five terraces, and after 30 a stone lookout on its top with a stone tablet and a telescope (days count from the first day you used it); after 20 chats a fountain, which becomes a lake with a wooden bridge after 100; with 3 companies a pier on the coast, and boats moored in its harbour with 5; and after 365 days a clock tower that keeps the real time. Each first takes a clear plot as big as a company’s and grows there; it never shrinks back, and no company can be put on it. The pier always stands on the coast with its harbour facing open sea, and no company can be put on the sea beyond it either. Move one elsewhere with Edit map; the pier only goes where its harbour can face open sea, and turns to face it. People sit on the benches, picnic and walk round the paths, climb the hill to look out, read the tablet or look through the telescope, toss coins into the fountain, stand on the bridge watching the water, sit at the end of the pier with their legs over the water and fish, or look up at the clock; they also sit on the grass by the shore or on the hilltop to take in the view. Sitting down, taking in the view or lost in thought, they stay 10 to 20 minutes, though those going home at nightfall get up first.</dd>
        </dl>
      </>
    ),
  },
  airchat: {
    label: 'Chats',
    title: 'Airport chats',
    alt: 'The airport staff in the lower right of the map, with their chat window open',
    body: (
      <>
        <p>Talk with the airport staff, with no employee to pick and no company involved. Use it to ask how the app works, or for work across companies: looking over companies and employees, and managing blueprints, employees and model providers.</p>
        <p className="fx-help-pit">The airport staff's commands can reach the whole computer, not just one project folder.</p>
        <dl>
          <dt>Opening</dt><dd>Click the airport staff's face in the lower right of the map to open the airport's chats on the right; a chat you pick from the list opens in the same place, the arrow before its name goes back to the list, the clock in its upper right lists every chat by name to go straight to another, and the + beside it starts a new one. Clicking the map, pressing Esc or clicking the face again puts it away, even with a chat open.</dd>
          <dt>Which page opens</dt><dd>Set by Airport staff opens on in Settings: Where I left off (the default: whatever it showed when you last put it away, be it a chat, the list or a new chat, with any detail sheets open over it; a new chat the first time, and the list if that chat has been deleted), New chat, or Chat list.</dd>
          <dt>How it differs from a company chat</dt><dd>Type # to pick a file or folder from your home folder one level at a time, not from a project folder. You can change the model and thinking level in the lower left of the message box, except during a reply. Everything else (attachments, queue, editing, handing over…) works as in a company's Chats.</dd>
          <dt>Blueprint</dt><dd>They work by the built-in Airport Staff blueprint, which gives their role and tools; it cannot be used to add employees.</dd>
          <dt>Skills</dt><dd>None are loaded up front. Type $ to bring any skill into the chat: the skill folders in your home folder, the skills each blueprint uses, and all the skills of every source in Airport → Sources. Skills sharing a name count once, the home folder's first.</dd>
          <dt>Working folder</dt><dd>The airport folder in the data directory.</dd>
          <dt>Unread mark</dt><dd>Replies you have not seen and chats waiting for your answer show on the blue mark at the upper right of the airport staff's face; the ring at its upper left counts the replies under way.</dd>
        </dl>
      </>
    ),
  },
  provider: {
    label: 'Model providers',
    alt: "A model provider's details: connection, models and the employees using it",
    body: (
      <>
        <p>Model providers supply the models employees can use, and you need at least one before adding employees. The types are Anthropic, OpenAI, Google Gemini and OpenAI compatible (such as DeepSeek or a local Ollama), signed in with an API key or a subscription. Providers list their models, so you do not type them. The list is read again when the app starts, and in the background when you open a model list more than 8 hours after the last read; to see a new model at once, press Reload models at the top right of the provider's page.</p>
        <p>Click a model on the provider's page to turn it off, and it no longer appears in any model list; click it again to turn it back on. Turn all off, beside the title, turns them all off at once; with all off it becomes Turn all on. Employees already on it keep working, and it stays off when the list is read again.</p>
        <p className="fx-help-pit">If a subscription signs out elsewhere or expires, the provider goes back to signed out and replies fail: press Sign in again under the message, then Reply again once signed in.</p>
        <dl>
          <dt>API key</dt><dd>The screen shows only the last four characters. The full key is kept in this computer's database, not in the settings files. OpenAI compatible also needs a Base URL.</dd>
          <dt>Subscription sign-in</dt><dd>Anthropic and OpenAI can use a Claude or ChatGPT subscription instead of an API key. A Claude subscription works through Claude Code: if this computer does not have it, you are asked to agree to the install, then sign in in the browser. On the web, start the backend first (<code>make dev</code>).</dd>
          <dt>What is left</dt><dd>Under the clock at the top left of the main screen, each provider shows what is left. A subscription has two rings, 5 hours and weekly: the number is the percentage left, with the time until it resets below. Over half left is green, 20% to 50% yellow, and under 20% red. An API key shows its balance when it can be read, and is left out when it cannot.</dd>
          <dt>Images</dt><dd>Models that cannot read images may report an error when they receive one.</dd>
          <dt>Change model</dt><dd>Employees using it are grouped by model. Press Change model beside one to move everyone on the island on that model, in every company and the HR Agency, to another model at once. Each keeps their own thinking level by default, or default if the new model does not take it; you can also pick one for all.</dd>
          <dt>Delete</dt><dd>A provider cannot be deleted while employees use its models; move them off first with Change model.</dd>
        </dl>
      </>
    ),
  },
  blueprint: {
    label: 'Blueprints',
    alt: "A blueprint's details: source, prompt, skills and tools",
    body: (
      <>
        <p>A blueprint is a template for employees: a prompt, skills and allowed tools. It has no model, because each employee picks their own. All companies share blueprints. When unsure which to use, pick the official Generalist; to change an official or built-in one, press Copy at the top right and edit your own copy.</p>
        <p className="fx-help-pit">Run commands has no sandbox, so employees can reach the whole computer. Allow it only for blueprints you trust.</p>
        <dl>
          <dt>Official blueprints</dt><dd>Generalist, Feature Planner, General-purpose Engineer, Researcher, Writer, Media Designer, UI Design Engineer, Review &amp; QA, Frontend Engineer, Backend Engineer, SRE Engineer and Poteto: 12 in all, from the official source, which cannot be changed or deleted. The General-purpose Engineer works by the skills Matt Pocock publishes on GitHub, and Poteto by those of its namesake. Official blueprints show in the app's language, but employees receive the English version plus a rule about which language to reply in. Your own blueprints are given as you wrote them.</dd>
          <dt>Built-in blueprint</dt><dd>Only Airport Staff, who work only in airport chats and cannot be hired.</dd>
          <dt>Blueprints from sources</dt><dd>A source can bring employee blueprints. The list is grouped by where they come from: yours, each source under its name, then built-in. Like built-in ones, blueprints from a source cannot be changed or deleted; copy one to change it, and the copy goes under yours.</dd>
          <dt>Skills</dt><dd>Every source in Airport → Sources is listed with its skills; click a skill to light it up and use it. Ticking a source's name uses all its skills, including ones added later, and a skill you dim is left out. With the name unticked, only the lit skills are used. If skills in use from two sources share a name, they turn red; dim one of them.</dd>
          <dt>Company folder skills</dt><dd>Whatever the blueprint, employees also read the skills in <code>.agents/</code>, <code>.team-work/</code>, <code>.codex/</code> and <code>.claude/</code> in the company's folder, and these win over a blueprint skill with the same name.</dd>
          <dt>Tools</dt><dd>Read files, write files, web search and run commands. Reading files also lets employees see PNG, JPEG, GIF and WebP images (up to 3.75MB each).</dd>
          <dt>MCP tools</dt><dd>Employees whose blueprint can run commands can use the MCP servers listed in <code>~/.team-work/mcp.json</code>. It uses the same <code>mcpServers</code> format as Claude Code and Cursor, so you can copy entries over: a local server takes <code>command</code>, <code>args</code> and <code>env</code>, a remote one <code>url</code> and <code>headers</code>, and <code>{'${NAME}'}</code> becomes the environment variable. By default the tools can only be called from the script tool, which then turns on by itself; <code>"exposure": "direct"</code> lists them like other tools, and <code>"hidden"</code> leaves them out. Changes count from the next piece of work, and a server that cannot be reached is noted in the chat. Remote servers cannot sign in with OAuth yet; pass a key in <code>headers</code>.</dd>
          <dt>Hook</dt><dd><code>~/.team-work/hooks.json</code> runs commands while employees work, in Claude Code's hooks format. It applies to every company; settings in project folders are not read. The events are SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure and Stop, with <code>"type": "command"</code>. Matchers also know Claude Code's tool names, such as Bash for running commands and Write for writing files. Exit code 2 blocks a tool call and tells the employee stderr; other non-zero exit codes are only reported.</dd>
          <dt>Managing</dt><dd>Tools also decide whether an employee can manage blueprints, employees and model providers. Read files lets them view these, write files or run commands also lets them add and change them, and web search alone allows neither. Official and built-in blueprints can all read and write.</dd>
          <dt>Hide</dt><dd>Point at a blueprint in the list and press the eye on the right to hide it, official ones too; the same button is at the top right of its page. A hidden blueprint is faded, cannot be picked when hiring and employees cannot see it; employees already on it work as before, and you can still edit it.</dd>
          <dt>Added or changed by employees</dt><dd>A blueprint an employee adds can be used at once. A change is written only if you agree, even when employees change their own. Once you agree, a reply under way stays as it is, and the next reply uses the new blueprint. Built-in blueprints and those from Git or a source cannot be changed.</dd>
          <dt>Known limit</dt><dd>An employee who can run commands could still edit the settings files directly and reload them, without asking you.</dd>
          <dt>Older GitHub blueprints</dt><dd>Blueprints imported from GitHub earlier can still change their name, repo and version.</dd>
          <dt>Delete</dt><dd>A blueprint no one uses is deleted with two presses of the bin. While employees use it, you first see everyone on it in every company and pick another blueprint for all of them to move to; then it is deleted. Their names, looks, models and memories stay; work already running finishes as it was, and later work uses the new blueprint.</dd>
        </dl>
      </>
    ),
  },
  sources: {
    label: 'Sources',
    alt: "A source's details: version, what an update changes, and skills",
    body: (
      <>
        <p>A source is where skills and employee blueprints come from: a GitHub repo at a branch, or a folder on this computer. All blueprints and custom employees share them, and a blueprint picks the skills it uses from them. The employee blueprints a source brings are listed on the Blueprints tab, under the source's name.</p>
        <p className="fx-help-pit">A newer version of a source is not used by default: open it and press Apply update, or turn on Apply updates automatically.</p>
        <dl>
          <dt>Add</dt><dd>Adding a GitHub source first reads its skills and employee blueprints, and it can be added only once something is found. A repo at a branch is downloaded only once.</dd>
          <dt>Employee blueprints</dt><dd>Put them in <code>blueprints/</code> at the top of the source, one YAML file each, named with letters, digits, <code>-</code> and <code>_</code> only. An employee blueprint has <code>name</code>, <code>prompt</code>, <code>comment</code>, <code>tools</code> (<code>read_file</code>, <code>write_file</code>, <code>web_search</code>, <code>run_command</code>) and <code>skills</code>, and may have <code>look</code>. Each of its <code>skills</code> names a <code>repo</code> (with <code>ref</code> and <code>path</code> if needed), the full path of a folder on this computer, or a folder in the source, and picks with <code>include</code> and <code>exclude</code>. Files that cannot be read are listed under Could not be read on the source. <code>~/.team-work/</code> is the app's own folder, read for skills only.</dd>
          <dt>Several languages</dt><dd>An employee blueprint's <code>name</code>, <code>prompt</code> and <code>comment</code> can be one text, or one each for <code>en</code>, <code>zh</code>, <code>zh-Hans</code>, <code>ja</code> and <code>ko</code>. The app shows the language you picked, else English, else the first one written; employees get the English when there is one.</dd>
          <dt>Official source</dt><dd><code>yanun0323/Team-Work-Source</code> brings the official blueprints. Everyone has it, it cannot be removed, and it applies updates by itself by default. It downloads the first time you use the app, which needs the network; after that, the downloaded version works offline. If an employee's blueprint is gone (the source dropped it, its file was renamed, or you upgraded from an older version), they are marked Blueprint gone and listed first among employees. Their replies fail and say why; edit them and pick another blueprint to go on.</dd>
          <dt>Listed by themselves</dt><dd><code>~/.agents/</code>, <code>~/.team-work/</code>, <code>~/.codex/</code> and <code>~/.claude/</code> are listed as local sources. So are the GitHub repos the official blueprints read, such as <code>mattpocock/skills</code> for the General-purpose Engineer, checked for updates like the ones you add.</dd>
          <dt>Check for updates</dt><dd>Sources are checked every hour; to check now, press the refresh button at the top right of a source. When a newer version is out, a red ! shows before the source in the list, and opening it lists the skills and employee blueprints added and removed, and the blueprints and employees affected. A folder has no versions: after changing its files, press Reload at the top right.</dd>
          <dt>When a blueprint is removed</dt><dd>If a newer version drops a blueprint employees are using, they switch to their own settings when it is applied, keeping what they had. They are listed under Switch to their own settings before you apply it.</dd>
          <dt>Skills</dt><dd>A source's page lists its skills by folder. Click a skill to open it on the next sheet, with what it is for, where its file is and its full text.</dd>
          <dt>Apply updates automatically</dt><dd>Off by default. When on, the source is stamped Auto-update, a newer version is used as soon as it is found, and a red dot shows before the source until you open it.</dd>
          <dt>Versions</dt><dd>Everyone using a source uses the same version. Work under way keeps the version it started with, and offline, the versions already downloaded still work.</dd>
          <dt>Delete</dt><dd>A source cannot be deleted while blueprints or employees use it, employees working by a blueprint it brings included. Its own blueprints do not count; they go with it.</dd>
        </dl>
      </>
    ),
  },
  stats: {
    label: 'Usage',
    alt: "The airport's Usage tab: totals, a bar for each day, and a list by provider and model",
    body: (
      <>
        <p>See how much the whole app has used models: tokens, cost and the trend day by day, then each provider and model. Use it to find the model that costs most, or the day usage jumped.</p>
        <p className="fx-help-pit">Cost counts only models with a price; subscriptions and models without one show a dash. Only usage since recording began is counted.</p>
        <dl>
          <dt>Period</dt><dd>The last 30 days or all time.</dd>
          <dt>Bars</dt><dd>One for each day, coloured by model. Point at one and the list below shows that day's numbers for the moment.</dd>
          <dt>Share</dt><dd>Each row's part of the list's total tokens, or of that day's while you point at a bar.</dd>
          <dt>Tokens</dt><dd>Leave out what was read back from the cache. Cache hit rate is the part of all input that was read back.</dd>
        </dl>
      </>
    ),
  },
  airterminal: {
    label: 'Terminal',
    title: 'Airport terminal',
    alt: "The airport's Terminal tab: zsh in the home folder",
    body: (
      <>
        <p>A real zsh in your home folder, belonging to no company: for things outside any project, such as signing in to a command-line tool or installing software. It starts the first time you open this tab.</p>
        <p className="fx-help-pit">By default the terminal ends when you close the airport, stopping whatever was running; tick Keep terminals in Settings to keep it.</p>
        <dl>
          <dt>Employees reading it</dt><dd>In airport chats, the airport staff can read the last 5,000 lines this terminal has shown, but cannot type into it. Company chats read their own company's terminal.</dd>
          <dt>Everything else</dt><dd>The keyboard, when it ends and the terminal startup command work as in a company's Terminal.</dd>
        </dl>
      </>
    ),
  },
  settings: {
    label: 'Settings',
    title: 'Airport settings',
    alt: "The airport's Settings tab: general, controls, features and game objects",
    body: (
      <>
        <p>Preferences for the whole app, applied at once. Language is kept by the backend, and the other options only on this computer.</p>
        <p className="fx-help-pit">After editing the settings files in <code>~/.team-work</code> outside the app, press Reload settings for them to apply.</p>
        <dl>
          <dt>Language</dt><dd>The language of the interface and of official and built-in blueprints, and the one employees reply in. Employees switch from their next reply, and old messages stay as they are.</dd>
          <dt>Default pages</dt><dd>Which tab the airport and a company open on. By default, Where I left off: the tab and any detail sheets they had when you last put them away (sheets Esc or a click on the map put away just before count too), kept for each company; Model providers and Chats the first time.</dd>
          <dt>Auto-switch default page</dt><dd>Set to On: unread chats first by default: a chat that is unread or waiting for your answer opens Chats; with nothing waiting, the default tab opens.</dd>
          <dt>Auto view</dt><dd>What the camera does when you click a company, the airport or a spot for a new company, or open your profile. Pan and zoom (the default) moves there, zooms in and locks the map. Pan only moves there: you can zoom but not pan. Off leaves the camera alone.</dd>
          <dt>Clicking the map</dt><dd>What a click on the map does while a company or the airport is open. Goes back to the main screen puts it away, detail sheets and all. Closes pages first (the default) puts away any open detail sheets first; click again to put away the company or airport.</dd>
          <dt>Music and sounds</dt><dd>Music and effects have separate volumes, each with a mute beside its slider, and each kind of sound can be turned off or previewed on its own. Mute in background is on by default, so sound stops when you switch to another app. Notifications sound when a chat gets a new reply; a chat you have open stays quiet. Sound starts after your first click or key press.</dd>
          <dt>System notifications</dt><dd>Mac app only, on by default. While the app is in the background, a chat with a new reply shows a macOS notification; click it to open that chat. The number on the Dock icon is everything waiting. macOS asks once for permission; if you said no, turn it on in System Settings → Notifications.</dd>
          <dt>Keep terminals</dt><dd>Off by default. When on, a terminal keeps running when you leave the company or the airport, is there when you return, and ends when the app closes.</dd>
          <dt>Full-width panels</dt><dd>Off by default. When on, detail panels cover the company or the airport instead of the left half of the window, leaving only a strip of it on the right. The company or airport behind them can't be used meanwhile; a click on that strip puts the panels all away. The button in a panel's bottom right corner turns this on and off too, and it is remembered.</dd>
          <dt>Debug overlay</dt><dd>Off by default. When on, a debug strip appears in the map's bottom right corner: frames a second, draw calls a frame, milliseconds a frame, and a slider to set the island's time of day.</dd>
          <dt>Terminal startup command</dt><dd>Under Advanced. When filled in, each new terminal runs it as it starts.</dd>
          <dt>Game objects</dt><dd>Turn off details, shadows, people on the map, plane animation or clouds to make the screen run more smoothly. Time of day sets day and night: real time, Minecraft (a whole day in 20 minutes), always day or always night. Building at work picks what shows off both sides of a company's building while it works.</dd>
          <dt>Auto-name chats</dt><dd>Under System, off by default. When on, pick a model and thinking level: each new chat's first message is sent to that model to name it, and its usage counts toward that chat's tokens. Until it is named, the list shows the first message. Edit the name at the top of a chat directly; clearing it shows the first message again. A name you give is never replaced.</dd>
          <dt>Image generation</dt><dd>Under System, pick a ChatGPT subscription and every employee gets the <code>image_gen</code> tool to make or edit pictures, saved as PNG files in the working folder, or as GIFs of 2–16 frames for an animation. You can also tick Default image generation provider when adding or editing a ChatGPT subscription. You can also pick an image model advertised by a compatible provider to generate PNGs from text. Pick None to turn it off.</dd>
          <dt>Use Codex skills / Use Claude skills</dt><dd>Under System, both on by default. Turn one off and no blueprint reads the skills in <code>~/.codex/</code> or <code>~/.claude/</code> any more, though blueprints still list the folder. The same options cover <code>.codex/</code> and <code>.claude/</code> in a company's folder.</dd>
          <dt>Global employee rules</dt><dd>Under System. Every employee in every company receives them. They are stored in <code>~/.team-work/AGENTS.md</code>, and edits made outside the app apply from the next run or reply.</dd>
          <dt>Experimental</dt><dd>Script tool is on by default: employees can write a short script that chains several read-only tools (reading files, searching and so on) and bring back only the result, saving round trips and tokens; a change applies from the next reply. Semantic search is off by default and shows only on a Mac with Apple silicon and macOS 27 or later: when on, employees can search code by what it does, not just by matching text. The first time, it downloads a model and builds an index, and it applies after the app restarts.</dd>
          <dt>Settings files</dt><dd>Interface preferences, companies, employees, your own blueprints, and providers are stored as files under <code>~/.team-work</code>; built-in ones and those from sources are not there. A reload applies only if the whole batch passes its checks; otherwise the current settings stay. Open settings folder shows this location in Finder.</dd>
          <dt>Reset to defaults</dt><dd>At the bottom of the page; press it twice. Every setting on the page returns to its default, including the language and the terminal startup command. The global employee rules are kept.</dd>
        </dl>
      </>
    ),
  },
  about: {
    label: 'About',
    alt: "The About tab in Help: links, license and version number",
    body: (
      <>
        <p>Open the question mark at the top right of the map. The About tab has links, the license, the version number and Report an issue. This topic also covers updating and quitting the app.</p>
        <dl>
          <dt>Report an issue</dt><dd>Opens a new GitHub issue with the version already filled in; paste images straight into the issue.</dd>
          <dt>Check for updates</dt><dd>The version shows under the time at the top left of the main screen. The Mac app checks at launch and then every hour; when a new version is out, a red ! appears right of the time. Press it to update, and downloading and installing go on in the window that opens. To check right away, press the ↻ right of the time, or use Check for Updates… in the menu. The web version has none of these buttons.</dd>
          <dt>Quit</dt><dd>Closing the Mac app's window does not quit it: the Dock icon goes, and the app keeps working in the menu bar, where the number beside its icon is what is waiting for you; from there you can open the window, check for updates or quit. To quit, the power button beside the Airport title and Quit Team Work in the menu (⌘Q) both ask once first. Open terminals end with the app.</dd>
        </dl>
      </>
    ),
  },
  chat: {
    label: 'Chats',
    alt: 'A chat with an employee: a pencil under your message for editing, then the message box and attach button',
    body: (
      <>
        <p>Talk things over with employees and hand them work here: ask questions, change code, or settle things before starting. You can also bring several employees together in a meeting.</p>
        <p className="fx-help-pit">Editing or deleting messages does not undo files the employee changed. You are warned when the folder has uncommitted changes; commit what matters first.</p>
        <dl>
          <dt>Start</dt><dd>Press ＋ New chat and pick an employee at the bottom left of the message box; the default is the one from this company's last new chat. The model comes with the employee. Mention employees with @ in the message to start it with them instead; the pick at the bottom left greys out. The chat exists once you send the first message, and the bottom left then shows the employee's name and model; press the name to open them. If the employee’s name, model or thinking level changes, their next reply uses the new settings without a handoff. In a company, you can also open an employee and press the speech bubble at the top right to start a new chat with them.</dd>
          <dt>Meetings</dt><dd>Tick Meeting at the bottom left of a new chat's message box to pick two or more employees, or @ two or more in the first message; the first one picked or mentioned chairs it. Mention someone not there with @ to ask them in, and they see the chat so far. A meeting holds up to 6. The chair is the one stamped Chair at the bottom left of the message box; press it to hand the chair on. When the chair leaves the company, the next one takes over.</dd>
          <dt>Who replies</dt><dd>Without an @ mention, the chair replies. The To line shows who will reply. Press a name to see their details. Mention several employees or use @All and you’ll see replies one by one, but each employee answers without seeing the others’ replies to that question. They can look things up but can’t change files during this first round. Once everyone has answered, the last person mentioned reads all the replies and can ask a colleague to check something or take over. With @All, the chair does this and can also sum up. To have employees build on each other’s work from the start, put “answer in order” or “divide the work” right after the mentions. Only one employee per round may change blueprints or ask you something: the one mentioned alone, or else the chair. In group chats, the last speaker can pass the turn to one other participant, for example to take over part of the work, check a result or answer a disagreement; whoever takes it can pass it back or on. There is no limit on passes: they stop once what your message asked for is done, such as reaching a conclusion, or when you need to decide something. Simply mentioning a name does not ask them to reply. To step in, send a message or pause.</dd>
          <dt>Keys</dt><dd>Enter sends, Shift+Enter starts a new line, and Tab and Shift+Tab indent and outdent. You can pause a reply.</dd>
          <dt>Queue and Steer</dt><dd>A message sent while the employee replies waits above the message box, marked Queue, and goes when the reply ends, in order. Press Steer to send it as soon as the employee's next tool call ends instead. During independent answers or review, Steer starts a new round immediately. The pencil takes it back to the box. If that would put you over six attachments, the message stays in the queue. After a pause or a failed reply, queued messages stay unsent until you press Steer.</dd>
          <dt>Skills and files</dt><dd>Type $ to pick from the skills of everyone in the chat, or # to pick a file or folder in the project. A $skill-name in a message hands that skill's instructions to the employee; in a meeting, everyone replying that round gets them. Once sent, the employees, files, folders and skills a message mentions can be opened.</dd>
          <dt>Questions</dt><dd>When an employee needs you to decide, they stop and ask. Pick an option or type your answer, and they carry on.</dd>
          <dt>Agree to a change</dt><dd>When an employee wants to change a blueprint, an employee or a model provider, they stop and show the changes, before and after. Press Agree to write it or Refuse to leave it as it is, and the employee carries on either way. Sending a message instead counts as refusing.</dd>
          <dt>Attachments</dt><dd>Press the paper clip to pick images or files, or paste a screenshot. Each file can be up to 25MB, with 6 per message in total. Images over 3.75MB are shrunk automatically. Employees receive a text preview for text files; PDF, Office and other formats depend on the employee's tools and may not be readable.</dd>
          <dt>Copy a message</dt><dd>The copy button under a message copies its text.</dd>
          <dt>Edit a message</dt><dd>Press the pencil under your message: it and everything after it disappear, and its text and attachments return to the box to change and resend. Pressing it during a reply stops the reply. There is no undo. If there is a draft in the box, you’ll be asked to confirm before replacing it.</dd>
          <dt>Drafts</dt><dd>Text and attachments not yet sent stay in the box when you close the chat, ready when you come back; they are gone once the app closes. If sending fails, the text and attachments return to the box. Already writing the next message? Use Restore draft to switch between the two.</dd>
          <dt>Hand off to…</dt><dd>Press the branch icon under a message and pick an employee to copy the chat up to there into a new chat; the original stays as it is, and the new one opens on top of it (an airport chat's takes its place). Copy from your own message to stop at that message. Copy from an employee’s reply to include all replies to that question, with each speaker named. The new chat keeps the name with "Handoff: " in front, not the pin, goes to the top of the list, and waits for you to say something; the dashed line in it says which chat ID it was handed off from and to whom, and pressing it opens the original chat on top. A chat whose employee has left can be handed on the same way. A meeting handed to anyone, its chair too, becomes a one-on-one chat with them. An airport chat is only copied, to the airport staff.</dd>
          <dt>Made by employees</dt><dd>A blueprint or provider an employee creates in a chat is pinned under the message it was made at; click it to open it.</dd>
          <dt>List and name tags</dt><dd>While an employee replies, three dots bounce on the list, and a reply you have not seen shows a round dot. A chat is marked as read when it’s in front, the latest reply has loaded and you’re at the bottom. On the map, a company's name tag counts chats waiting for you (unread, or waiting for your answer) in blue; the grey ring spinning before its name counts chats being replied to.</dd>
          <dt>Long chats</dt><dd>When a chat gets too long, the employee sums up the earlier part and carries on. While that happens the reply reads "Summing up earlier messages…", and then a divider reading "Earlier messages summed up" appears. All messages are kept. The screen loads the latest 100, and 100 more each time you scroll near the top. Browser search and selection cover only displayed messages. The employee reads only the summary from then on. The tokens used for this count toward the chat. The numbers under the box are about how much the next call sends, and the most the model can read. Set the limit for Google and compatible APIs on the provider; left empty it counts as 128K, and setting it too high lets a chat fail before it is summed up. How full a chat may get before it is summed up is set by the size of the limit under Auto compact in the airport's Settings, and 20K always stays free for the next reply. A meeting is summed up as soon as anyone in it reaches their point, with the chair's model writing the summary.</dd>
          <dt>Pin</dt><dd>Press the pin at the top right of a chat or on its row to keep it at the top of the list; press it again to unpin.</dd>
          <dt>Delete</dt><dd>Delete a chat at the top right; changes in the folder stay. When an employee leaves the company, their chats stay readable, but you cannot post in them.</dd>
        </dl>
      </>
    ),
  },
  crew: {
    label: 'Employees',
    alt: 'The Employees tab: grouped by blueprint, with model and thinking level under each name',
    body: (
      <>
        <p>Employees are the AI agents who work in a company. Each is made from a blueprint, then picks a model and thinking level. An employee can reply in several chats at once.</p>
        <p className="fx-help-pit">The more they do at once, the faster cost and subscription limits are used up.</p>
        <dl>
          <dt>Model and thinking level</dt><dd>The model list is grouped by provider, and models no provider offers but an employee still uses are under Other. The provider decides the thinking levels; default leaves it to the provider.</dd>
          <dt>Custom</dt><dd>Set Settings to Custom, then import from a blueprint and change it; it no longer follows the blueprint. None clears it. Custom settings belong to that employee alone, are deleted when they are dismissed, and come first in the list, under Custom.</dd>
          <dt>List</dt><dd>Each name has the model and thinking level under it; while they reply, the right side says Replying. HR Agency employees are listed too, faded. In lists for picking people, the white notes are the tools they can use.</dd>
          <dt>Memory</dt><dd>Memory comes in two kinds, and neither holds work progress. Company memory is this company's project conventions, paths, commands and pitfalls, on the company's Memory tab: everyone working here, including those from the HR Agency, reads and writes it, and each note shows who wrote it; it goes when the company is disbanded. Own memory is an employee's way of working that holds in any company, on the employee's details: it goes wherever they go, including when they are moved or copied, and is deleted when they are dismissed. Employees add and remove notes themselves, into company memory unless they say otherwise; you can add company notes, and edit or delete either kind.</dd>
          <dt>Dismiss</dt><dd>Their chats stay to read, but they can no longer speak in them. Every company keeps at least one employee who can work there, its own or one from the HR Agency, so with someone in the office a company's last employee can be dismissed.</dd>
          <dt>HR Agency</dt><dd>The domed building by the airport. Employees hired there are shared by the whole island: every company can pick them, and they work with that company's folder, rules and permissions. Of those who chatted in a company in the last 7 days, the latest 3 also walk about its office. The move button on an employee's details moves a company employee into the office, or a shared one into a company as its own. Moved into the office, they stay the same employee, keeping their work and chats, with nothing to hand over; moved into a company, they are dismissed where they were and hired anew, keeping name, look, settings, model, thinking level and their own memory, but no past chats, which stay to read. Company memory stays with the company. The office may have no employees as long as every company has someone who can work there. On another computer's island, the copy button on an employee's details copies them, with their own memory, to this computer's office: with skill sources only (Git sources are fetched again here, folders must be picked again) or with the skill files; pick a model first if this computer lacks theirs.</dd>
        </dl>
      </>
    ),
  },
  files: {
    label: 'Files',
    alt: "The company file's Files tab: the project folder's tree",
    body: (
      <>
        <p>Browse the company's project folder to read a file, look at a picture or change a few lines without leaving the app. You can also make, rename, or move files and folders to the Trash; to move something into another folder, use Finder.</p>
        <p className="fx-help-pit">If an employee, the terminal or another editor changed a file after you opened it, saving is refused, so their change is not overwritten. Copy out your changes, then press Reload.</p>
        <dl>
          <dt>The tree</dt><dd>A folder is read only when you open it, so hidden files, <code>.git</code> and <code>node_modules</code> are all there; what <code>.gitignore</code> leaves out is shown faded. Hover over a folder for buttons at its right end to add to it, rename it, delete it, or open it in Finder. Open folders are read again when you come back to the tab or the app.</dd>
          <dt>Add, rename, delete</dt><dd>Press + New, or + on a folder, and type the name right in the tree; end it with <code>/</code> for a folder. A new file opens once it is made. Rename a folder on its row, and a file by its title once it is open. Delete takes two presses and moves it to the Trash, where you can put it back.</dd>
          <dt>Opening</dt><dd>Markdown is formatted, code is coloured, and PNG, JPG, GIF and WebP show as pictures. SVG shows as a picture too, and as its source when you edit it. Other files, and text files over 1 MiB, show why they cannot be previewed; you can show them in Finder.</dd>
          <dt>Editing</dt><dd>Press Edit at the top right of a text file. Code is coloured as you type; Markdown uses a plain text box. Save saves and puts it away; Command+S (Ctrl+S) saves and keeps editing. Files with CRLF line endings are saved with CRLF.</dd>
          <dt>Drafts</dt><dd>Put it away unsaved and the draft stays, marked by a red dot in the tree; press Edit again to carry on, or Discard changes to drop it. Drafts last until the app closes. Closing the company file or going to another company asks first when there are unsaved changes.</dd>
        </dl>
      </>
    ),
  },
  terminal: {
    label: 'Terminal',
    alt: "The company file's Terminal tab: zsh on a black sticky note",
    body: (
      <>
        <p>A real zsh in the project folder. It loads your <code>~/.zshrc</code>, so you can run commands, use vim and press Ctrl+C. It starts the first time you open this tab.</p>
        <p className="fx-help-pit">By default the terminal ends when you close the company file or change company, stopping whatever was running; tick Keep terminals in Airport → Settings to keep it.</p>
        <dl>
          <dt>When it ends</dt><dd>It keeps running while you switch tabs. With Keep terminals on, it runs until the app closes or the company is disbanded, or for a ghost company, until you remove it from your island; one opened on a friend’s island ends when you go back to yours. On the web, a refresh counts as closing.</dd>
          <dt>Employees reading it</dt><dd>In company chats, employees whose blueprint has Read files or Run commands can read the last 5,000 lines the terminal has shown, but cannot type into it. Full-screen programs such as vim are left out. A reopened terminal starts a new record.</dd>
          <dt>Keyboard</dt><dd>Typing brings the keyboard back to the terminal from elsewhere, unless you are typing in another field; press F6 to leave it. Option works as Alt. Option+←→ moves by word, Command+←→ goes to the start or end of the line, Command+Delete deletes to the start of the line, Shift+Enter adds a line without running it, Command+K clears the screen, and Command+↑↓ scrolls to the top or bottom.</dd>
        </dl>
      </>
    ),
  },
  teamset: {
    label: 'Settings',
    title: 'Company settings',
    alt: "The company file's Settings tab: name, target branch, company employee rules and reply timeout",
    body: (
      <>
        <p>This company's own rules and limits: shared instructions for its employees, the target branch, and how long one reply may run.</p>
        <p className="fx-help-pit">Company employee rules are the AGENTS.md file in the project folder: edits on either side sync, but nothing is committed automatically.</p>
        <dl>
          <dt>Company employee rules</dt><dd>Shared instructions for every employee of this company, on top of the blueprint's prompt.</dd>
          <dt>Target branch</dt><dd>The building's height goes by the size of this branch's files. The list is saved when the company is created, so branches made later do not appear.</dd>
          <dt>Reply timeout</dt><dd>How long an employee's one reply can run before it stops.</dd>
          <dt>Disband company</dt><dd>Employees you tick move to the HR Agency with their own memory; the other employees, company memory and chats are removed. It ends open terminals and turns unused land back into sea. Blueprints stay. You can also delete the local files (off by default).</dd>
        </dl>
      </>
    ),
  },
}

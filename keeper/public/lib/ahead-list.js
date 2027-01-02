// Which addresses the pages ask for, so that lib/ahead.js can ask before they are opened.
const OWN_WORK = ['/today', '/settings', '/evolution', '/creature/model']
/** What a page asks for when it is opened, `:c` for the agent. A page that is not here is only not asked for ahead. What the app
 *  asks for all the time (lib/house.js) is known anyway; what takes the house long stays out. */
export const ASKS = {
  agents: ['/chat/ties', '/society/works', '/roles', '/family', '/drafts'], untried: ['/drafts', '/training'], 'lab-now': ['/drafts', '/training', '/trials', '/experiments'], work: ['/jobs', '/team-projects', '/starts', '/costs'], needs: ['/telegram'],
  whiteboards: ['/whiteboards?closed=1'], sent: ['/chat/files?limit=60'], lab: ['/trials', '/models'], family: ['/family'], experiments: ['/experiments', '/models'],
  house: ['/models', '/connections', '/costs'], app: ['/telegram', '/evoflock'], models: ['/models', '/plans/chatgpt'],
  connections: ['/connections', '/connection-kinds'], access: ['/access/grid', '/roles'], computers: ['/house-file', '/environments', '/hosts'], temporary: ['/temporary'], new: ['/models', '/temporary'],
  home: [...OWN_WORK, '/brain/topics'].map((p) => `/c/:c${p}`), own: ['/c/:c/settings', '/c/:c/creature/model', '/c/:c/steady'], story: ['/c/:c/projects', '/team-projects'],
  mind: ['/c/:c/brain/topics', '/c/:c/brain?live=1&after=0&limit=300', '/c/:c/brain', '/c/:c/wakes', '/c/:c/versions'], versions: ['/c/:c/versions', '/c/:c/now', '/family'],
}

// Reads public GitHub data into profile/data/github.json (and the avatar next to it).
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const dir = new URL('./', import.meta.url);
const config = JSON.parse(await readFile(new URL('config.json', dir), 'utf8'));
const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('No GITHUB_TOKEN set: skipping the fetch. Cards will use labelled sample data.');
  process.exit(0);
}

const login = config.username;
const headers = { authorization: `Bearer ${token}`, 'user-agent': 'profile-cards', 'content-type': 'application/json' };

// Returns data plus any partial errors; a missing project repository is a partial error, not a failure.
async function gql(query, variables = {}) {
  const res = await fetch('https://api.github.com/graphql', { method: 'POST', headers, body: JSON.stringify({ query, variables }) });
  if (!res.ok) throw new Error(`GitHub GraphQL answered ${res.status}: ${await res.text()}`);
  const body = await res.json();
  if (!body.data) throw new Error(JSON.stringify(body.errors));
  return body;
}

const { data: { user }, errors } = await gql(`query($login:String!){
  user(login:$login){
    login name createdAt
    followers{totalCount} pullRequests{totalCount} issues{totalCount}
    contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{date contributionCount contributionLevel}}}}
  }}`, { login });
if (!user) throw new Error(`GitHub user "${login}" was not found. ${JSON.stringify(errors ?? '')}`);
if (errors) throw new Error(JSON.stringify(errors));

// Commits: contributionsCollection covers at most one year, so ask for each year since sign-up.
const now = new Date();
const years = [];
for (let y = new Date(user.createdAt).getUTCFullYear(); y <= now.getUTCFullYear(); y++) years.push(y);
const { data: perYear, errors: yearErrors } = await gql(`query($login:String!){user(login:$login){${years.map(y =>
  `y${y}:contributionsCollection(from:"${y}-01-01T00:00:00Z",to:"${y}-12-31T23:59:59Z"){totalCommitContributions}`).join(' ')}}}`, { login });
if (yearErrors) throw new Error(JSON.stringify(yearErrors));
const commits = Object.values(perYear.user).reduce((n, c) => n + c.totalCommitContributions, 0);

// Public repositories the user owns. Forks count as repos, but not towards stars or languages.
let repos = 0, stars = 0, after = null;
const languages = {};
do {
  const { data, errors: e } = await gql(`query($login:String!,$after:String){user(login:$login){
    repositories(first:100,after:$after,ownerAffiliations:OWNER,privacy:PUBLIC){
      totalCount pageInfo{hasNextPage endCursor}
      nodes{isFork stargazerCount languages(first:30,orderBy:{field:SIZE,direction:DESC}){edges{size node{name}}}}
    }}}`, { login, after });
  if (e) throw new Error(JSON.stringify(e));
  const page = data.user.repositories;
  repos = page.totalCount;
  for (const repo of page.nodes) {
    if (repo.isFork) continue;
    stars += repo.stargazerCount;
    for (const { size, node } of repo.languages.edges) languages[node.name] = (languages[node.name] ?? 0) + size;
  }
  after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
} while (after);

// Check each project repository. Only public ones get a link in the README.
const projects = {};
for (const { repo } of config.projects) {
  if (!repo) continue;
  const [owner, name] = repo.split('/');
  const { data } = await gql('query($owner:String!,$name:String!){repository(owner:$owner,name:$name){url isPrivate}}', { owner, name });
  const found = data.repository;
  projects[repo] = found && !found.isPrivate ? { public: true, url: found.url } : { public: false };
  if (!projects[repo].public) console.warn(`Project repository ${repo} is not public (or does not exist): its card will not be a link.`);
}

// Public email and avatar.
const res = await fetch(`https://api.github.com/users/${login}`, { headers });
if (!res.ok) throw new Error(`GitHub REST answered ${res.status}`);
const profile = await res.json();

const data = new URL('data/', dir);
await mkdir(data, { recursive: true });
const avatar = await fetch(`${profile.avatar_url}${profile.avatar_url.includes('?') ? '&' : '?'}s=460`);
if (avatar.ok) await writeFile(new URL('avatar', data), Buffer.from(await avatar.arrayBuffer()));
else console.warn(`Could not download the avatar (${avatar.status}).`);

const { totalContributions, weeks } = user.contributionsCollection.contributionCalendar;
const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
await writeFile(new URL('github.json', data), JSON.stringify({
  login: user.login,
  email: profile.email ?? '',
  commits, stars, repos, languages, projects,
  pullRequests: user.pullRequests.totalCount,
  issues: user.issues.totalCount,
  followers: user.followers.totalCount,
  calendar: {
    total: totalContributions,
    days: weeks.flatMap(w => w.contributionDays.map(d => ({ date: d.date, count: d.contributionCount, level: LEVEL[d.contributionLevel] }))),
  },
}, null, 2));
console.log(`Saved profile/data/github.json for ${user.login}.`);

// LICENSE_CODE JPL WHOIS: who holds a LIF domain name
import React, {useState, useEffect} from 'react';
import ReactDOM from 'react-dom/client';
import {lif_domain_parse, html_elm_frag_append, qs_append, qs_enc,
} from 'lif-kernel/util';
import {npm_to_lfile, lfile_parse} from 'lif-kernel/lpm';

// Domains
// The known endings of LIF domains. A name is the same name under all of
// them: the ending only decides how the name is shown and linked.
// The list is the one of lif-kernel/web/hosts.js.
const DOMAINS = ['pub.site', 'bright.life', 'lif.site', 'lifcoin.org',
  'lifcoin.com', 'lif-coin.com', 'lifnet.com', 'lifnet.net', 'lifnet.io',
  'lif.net', 'lifsite.com', 'site.center', 'zon.life', 'fartyfart.com'];

// the ending of the site we run on: whois.pub.site -> pub.site
function root_cur_get(){
  let h = location.hostname;
  if (/^[0-9.]+$/.test(h) || h.includes(':'))
    return DOMAINS[0]; // an IP address
  return lif_domain_parse(h).root;
}
const root_cur = root_cur_get();
const endings = DOMAINS.includes(root_cur) ? DOMAINS : [root_cur, ...DOMAINS];
const ending_known = e=>!!e && endings.includes(e);
// what the name registry accepts
const name_valid = name=>/^[a-z0-9_-]+$/.test(name);
// what the wallet lets you register
const name_can_register = name=>/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name);

// 'https://My-Name.pub.site:80/path' -> {name: 'my-name', ending: 'pub.site'}
// An unknown ending is stripped as well: only the left part is the name.
function query_parse(s){
  s = (s||'').trim().toLowerCase();
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[\/?#:].*$/, '');
  s = s.replace(/^\.+/, '').replace(/\.+$/, '');
  let i = s.indexOf('.');
  let label = i<0 ? s : s.slice(0, i);
  return {name: label.split('--')[0], ending: i<0 ? '' : s.slice(i+1)};
}

// URL of <sub>.<ending>: on our own ending keep the protocol and the port
function site_url(sub, ending){
  if (ending==root_cur){
    return location.protocol+'//'+sub+'.'+ending
      +(location.port ? ':'+location.port : '');
  }
  return 'https://'+sub+'.'+ending;
}

// ?q= of the page, or else its path: /my-name or /my-name.pub.site
function url_q_get(){
  return new URLSearchParams(location.search).get('q')
    ||location.pathname.slice(1);
}
// changes ?q= without loading the page. The path is dropped: the name is
// in ?q= from now on
function url_q_set(q){
  let u = new URL(location.href);
  u.pathname = '/';
  if (q)
    u.searchParams.set('q', q);
  else
    u.searchParams.delete('q');
  if (u.href==location.href)
    return;
  history.replaceState(null, '', u);
}

// Lookup
async function json_get(url, what){
  let res = await fetch(url);
  if (!res.ok)
    throw Error(what+' failed: HTTP '+res.status);
  return await res.json();
}

// {free: true} or {kv: {tx, vout, val}}
async function whois_lookup(name){
  let url = qs_append(location.origin+'/.lif.net/lif_kv',
    {key: 'dns/'+name});
  let kv = await json_get(url, 'name lookup');
  if (!kv)
    throw Error('name lookup failed: empty answer');
  if (kv.not_found)
    return {free: true};
  if (!kv.val)
    throw Error('name lookup failed: invalid answer');
  return {kv};
}

async function tx_get(txid){
  return await json_get(location.origin+'/.lif.net/blockstream/tx/'+txid,
    'transaction lookup');
}

// the webapp of a name: an npm: or git: link, or a pkg ({lif: {webapp}})
// returns {str, l}: l is the parsed link, missing when it failed to parse
function webapp_parse(val){
  let w = val.webapp ?? val.site; // site: before 01-Dec-2026
  if (w && typeof w=='object')
    w = w.lif?.webapp||w.webapp;
  if (!w || typeof w!='string')
    return;
  let lfile = npm_to_lfile(w);
  let l = lfile && lfile_parse(lfile);
  return {str: w, l: l||undefined};
}

// Links of a parsed webapp link, to the page of its npm/github/gitlab
// repository: {kind, title, home, file(path)}. path: '/dir/file'
function repo_links(l){
  let ver = l.ver ? l.ver.slice(1) : '';
  if (l.reg=='npm'){
    let home = 'https://www.npmjs.com/package/'+l.name;
    if (l.ver_type=='final')
      home += '/v/'+ver;
    // app.unpkg.com/<pkg>@<ver>/files/<file>: shows the file as github does
    let files = 'https://app.unpkg.com/'+l.name+'@'+(ver||'latest')+'/files';
    return {kind: 'npm', title: l.name+l.ver, home, file: path=>files+path};
  }
  if (l.reg=='git'){
    let base = 'https://'+l.host+'/'+l.name;
    // a branch, tag or commit. 'latest' and semver ranges are not git refs
    let is_ref = ver && ver!='latest' && l.ver_type!='semver';
    let ref = is_ref ? ver : 'HEAD';
    let dash = l.host=='github.com' ? '' : l.host=='gitlab.com' ? '/-' : null;
    let ret = {kind: l.host, title: l.host+'/'+l.name+l.ver, home: base};
    if (dash==null)
      return ret;
    if (is_ref)
      ret.home = base+dash+'/tree/'+ref;
    ret.file = path=>base+dash+'/blob/'+ref+path;
    return ret;
  }
  if (l.reg=='https' || l.reg=='http'){
    let home = l.reg+'://'+l.host+(l.submod ? l.submod.slice(0, -1) : '')
      +l.path;
    return {kind: l.host, title: home, home};
  }
}

// the directory of the package inside its repository: '' or '/submod'
const pkg_dir = l=>l.submod ? l.submod.slice(0, -1) : '';

// package.json of the webapp, as the kernel reads it
async function pkg_get(l){
  return await json_get('/.lif/'+l.lmod+'/package.json?raw', 'package.json');
}

// the file that starts the webapp: named by the link itself, or by
// pkg.lif.webapp / pkg.webapp
function webapp_entry(l, pkg){
  if (l.path){
    let exp = pkg?.exports?.['.'+l.path];
    return typeof exp=='string' ? exp : '.'+l.path;
  }
  return pkg?.lif?.webapp||pkg?.webapp;
}

// Components
// the icon of the WHOIS card of lif-start, at a fixed commit
const whois_icon = '/.lif/git/github.com/kemalgoksu/whois-lookup'
  +'@ee99a47821f21e937f32374e4867189da1d114de/icons/icon-128.png';
const github_icon = '/.lif/git/github.com/primer/octicons/icons'
  +'/mark-github-24.svg';

// loads fn() again when deps change: {loading} | {val} | {error}
function use_load(fn, deps){
  const [st, setSt] = useState({loading: true});
  useEffect(()=>{
    let cancelled = false;
    setSt({loading: true});
    (async()=>{
      try {
        let val = await fn();
        if (!cancelled)
          setSt({val});
      } catch(e){
        if (!cancelled)
          setSt({error: ''+(e?.message||e)});
      }
    })();
    return ()=>{ cancelled = true; };
  }, deps);
  return st;
}

const Ext = ({href, children})=>
  <a href={href} target="_blank" rel="noopener">{children}</a>;

const Row = ({title, children})=>(
  <div className="row">
    <div className="row-title">{title}</div>
    <div className="row-val">{children}</div>
  </div>
);

const Loading = ()=><span className="dim">loading...</span>;
const Failed = ({error})=><span className="error">{error}</span>;

// when the name was registered, who holds it, and its transaction
function Tx_rows({kv, ending}){
  let tx = use_load(()=>tx_get(kv.tx), [kv.tx]);
  let explorer = site_url('explorer', ending);
  let st = tx.val?.status;
  let owner = tx.val?.vout?.[+kv.vout]?.scriptpubkey_address;
  return (
    <>
    <Row title="Registered / last updated">
      {tx.loading && <Loading />}
      {tx.error && <Failed error={tx.error} />}
      {tx.val && !st?.confirmed &&
        <span>not in a block yet (waiting to be mined)</span>}
      {st?.confirmed &&
        <span>
          {new Date(st.block_time*1000).toLocaleString()} {' - block '}
          <Ext href={explorer+'/block/'+st.block_hash}>
            #{st.block_height}</Ext>
        </span>}
    </Row>
    <Row title="Owner">
      {tx.loading && <Loading />}
      {tx.error && <Failed error={tx.error} />}
      {tx.val && !owner && <span className="dim">unknown</span>}
      {owner &&
        <Ext href={explorer+'/address/'+owner}>
          <span className="mono">{owner}</span></Ext>}
    </Row>
    <Row title="Transaction">
      <Ext href={explorer+'/tx/'+kv.tx}>
        <span className="mono">{kv.tx}</span></Ext>
      {' output '+kv.vout}
    </Row>
    </>
  );
}

// the webapp of the name: its repository page, package.json and start file
function Webapp_rows({val}){
  let webapp = webapp_parse(val);
  let l = webapp?.l;
  let links = l && repo_links(l);
  let has_pkg = l && (l.reg=='npm' || l.reg=='git');
  let pkg = use_load(async()=>{
    if (has_pkg)
      return await pkg_get(l);
  }, [l?.lmod]);
  if (!webapp){
    return (
      <Row title="Webapp">
        <span className="dim">this name has no webapp</span>
      </Row>
    );
  }
  if (!links){
    return (
      <Row title="Webapp">
        <span className="mono">{webapp.str}</span>{' '}
        <span className="error">(could not parse this link)</span>
      </Row>
    );
  }
  let dir = pkg_dir(l);
  let entry = webapp_entry(l, pkg.val);
  let entry_file = typeof entry=='string' && entry.startsWith('./')
    ? dir+entry.slice(1) : null;
  // an entry that is a link to another package
  let entry_l = typeof entry=='string' && !entry_file
    ? webapp_parse({webapp: entry})?.l : null;
  let entry_links = entry_l && repo_links(entry_l);
  return (
    <>
    <Row title="Webapp">
      <span className="mono">{webapp.str}</span>
      <div><Ext href={links.home}>{links.title}</Ext></div>
    </Row>
    {has_pkg &&
      <Row title="package.json">
        {pkg.loading && <Loading />}
        {pkg.error && <Failed error={pkg.error} />}
        {pkg.val &&
          <span>
            {links.file
              ? <Ext href={links.file(dir+'/package.json')}>
                  {dir.slice(1)+(dir ? '/' : '')}package.json</Ext>
              : 'package.json'}
            {' - '+(pkg.val.name||'no name')
              +(pkg.val.version ? ' '+pkg.val.version : '')}
            {pkg.val.description &&
              <div className="dim">{pkg.val.description}</div>}
          </span>}
      </Row>}
    {has_pkg && pkg.val &&
      <Row title="Webapp start file">
        {!entry && <span className="dim">not set in package.json</span>}
        {entry_file && links.file &&
          <Ext href={links.file(entry_file)}>
            <span className="mono">{entry}</span></Ext>}
        {entry_file && !links.file && <span className="mono">{entry}</span>}
        {entry && !entry_file && entry_links &&
          <Ext href={entry_links.home}>
            <span className="mono">{''+entry}</span></Ext>}
        {entry && !entry_file && !entry_links &&
          <span className="mono">{JSON.stringify(entry)}</span>}
      </Row>}
    </>
  );
}

function Result({name, ending, res}){
  let domain = name+'.'+ending;
  let title = <span className="domain"><b>{name}</b>.{ending}</span>;
  if (res.invalid){
    return (
      <div className="result">
        <h2 className="error">"{name}" is not a valid name</h2>
        <p>A name has the letters a-z, the digits 0-9 and "-".</p>
      </div>
    );
  }
  if (res.loading){
    return (
      <div className="result">
        <h2 className="dim">Looking up {title}...</h2>
      </div>
    );
  }
  if (res.error){
    return (
      <div className="result">
        <h2>Could not look up {title}</h2>
        <p className="error">{res.error}</p>
      </div>
    );
  }
  if (res.free){
    return (
      <div className="result">
        <h2>{title} <span className="tag free">is available</span></h2>
        <p>No one registered this name yet.</p>
        {name_can_register(name)
          ? <a className="btn" href={site_url('wallet', ending)+'/'
              +qs_enc({get_domain: domain})}>
              Register {domain}</a>
          : <p className="dim">
              The wallet registers names of a-z, 0-9 and single "-" only.
            </p>}
      </div>
    );
  }
  let kv = res.kv;
  return (
    <div className="result">
      <h2>{title} <span className="tag taken">is registered</span></h2>
      <a className="btn" href={site_url(name, ending)}>Open {domain}</a>
      <div className="rows">
        <Tx_rows kv={kv} ending={ending} />
        <Webapp_rows val={kv.val} />
        <Row title="Record">
          <pre className="json">{JSON.stringify(kv, null, 2)}</pre>
        </Row>
      </div>
    </div>
  );
}

const App = ()=>{
  const [init] = useState(()=>{
    let p = query_parse(url_q_get());
    return {name: p.name,
      ending: ending_known(p.ending) ? p.ending : root_cur};
  });
  // input: what is typed. name: the name that is looked up
  const [input, setInput] = useState(init.name);
  const [ending, setEnding] = useState(init.ending);
  const [name, setName] = useState(init.name);
  const [res, setRes] = useState(null);
  // takes the typed text: the name, and ?q= without loading the page
  function commit(){
    let p = query_parse(input);
    setName(p.name);
    url_q_set(p.name ? p.name+'.'+ending : '');
    return p;
  }
  function on_input(v){
    let p = query_parse(v);
    // a full known domain was typed or pasted: split it at once
    if (ending_known(p.ending)){
      setInput(p.name);
      setEnding(p.ending);
      return;
    }
    setInput(v);
  }
  function on_submit(e){
    e.preventDefault();
    setInput(commit().name);
  }
  // while typing: look up shortly after the last key
  useEffect(()=>{
    let timer = setTimeout(commit, 400);
    return ()=>clearTimeout(timer);
  }, [input, ending]);
  useEffect(()=>{
    let cancelled = false;
    (async()=>{
      if (!name){
        setRes(null);
        return;
      }
      if (!name_valid(name)){
        setRes({name, invalid: true});
        return;
      }
      setRes({name, loading: true});
      try {
        let r = await whois_lookup(name);
        if (!cancelled)
          setRes({name, ...r});
      } catch(e){
        if (!cancelled)
          setRes({name, error: ''+(e?.message||e)});
      }
    })();
    return ()=>{ cancelled = true; };
  }, [name]);
  return (
    <div className="container">
      <a className="lif-logo" href="https://github.com/lif-zone/lif-coin">
        <img src="/.lif/npm/lif-kernel/lif.svg" />
      </a>
      <a className="github-link" href="https://github.com/lif-zone/lif-whois">
        <img src={github_icon} />
      </a>
      <h1><img className="title-icon" src={whois_icon} />WHOIS</h1>
      <p className="lead">Find who holds a LIF domain name, or get it.</p>
      <form className="search" onSubmit={on_submit}>
        <input className="search-name" value={input} autoFocus
          placeholder="your-name" spellCheck="false" autoCapitalize="none"
          autoComplete="off" onChange={e=>on_input(e.target.value)} />
        <select className="search-ending" value={ending}
          onChange={e=>setEnding(e.target.value)}>
          {endings.map(e=><option key={e} value={e}>.{e}</option>)}
        </select>
        <button className="search-btn" type="submit">Search</button>
      </form>
      {res && res.name==name &&
        <Result key={name} name={name} ending={ending} res={res} />}
    </div>
  );
};

function main(){
  html_elm_frag_append(document.head, `
    <meta name=viewport content='width=device-width, initial-scale=1' />
    <link rel=stylesheet href="${import.meta.resolve('./style.css')}" />
  `);
  document.title = 'WHOIS - LIF domain names';
  let _root = document.body.appendChild(document.createElement('div'));
  let root = ReactDOM.createRoot(_root);
  root.render(<App />);
}

main();

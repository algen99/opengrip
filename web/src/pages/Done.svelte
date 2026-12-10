<script lang="ts">
  // After a session: how the curve moved, the forecast against the holds rep by rep, then Save to
  // database or Discard. The session is already stored, so nothing is lost if the app closes here.
  import { rollCells, type DonePage } from "../app/app";
  import type { Actions } from "./actions";
  import RunHead from "./RunHead.svelte";
  let { page, act }: { page: DonePage; act: Actions } = $props();
</script>

<div class="page-head"><h1>{page.title}</h1></div><article class="panel section curve-change"><h2>Your curve</h2>{#each page.changes as c (c.name)}<div
  class="change-row"><span class="change-name">{c.name}</span><span class="change-value">{#if c.to === null}—{:else}<span class="roll" role="img"
  aria-label={c.to}>{#each rollCells(c.from ?? "", c.to) as cell, i (i)}{#if cell.digit}<span class="d" style="--from:{cell.from};--to:{cell.to}"><span><i>0</i><i>1</i><i>2</i><i>3</i><i>4</i><i>5</i><i>6</i><i>7</i><i>8</i><i>9</i></span></span>{:else}<span
  class="c">{cell.to}</span>{/if}{/each}</span>{/if} <small>{c.units}</small></span><span class="change-delta {c.css}">{c.delta}</span></div>{/each}</article>
<article class="panel run {page.zone}{page.probe ? ' probe-theme' : ''}" data-backup-after={page.id}>
  <RunHead zone={page.zoneTitle} gripper={page.gripper} side={page.side} detail={page.detail} />
  {@html page.chart}
  <div class="table-wrap"><table class="session-list recap-table"><thead><tr><th>Rep</th><th>Forecast</th><th>Hit</th>
    <th>Difference</th></tr></thead><tbody>{#each page.rows as row (row.rep)}<tr><td>{row.rep}</td><td>{row.planned}</td><td>{row.hit}</td><td
    class={row.css}>{row.difference}</td></tr>{/each}</tbody></table></div>
  {#if page.confirm}<div class="decide confirm"><p>Delete this session for good?</p><form method="post" action="/train/discard" data-swap="follow"
    onsubmit={act.follow}><input type="hidden" name="id" value={page.id}><button class="danger rect" name="confirm" value="1">Discard</button></form><a
    class="button secondary rect" data-swap href={page.here}>Keep it</a></div>
  {:else}<div class="decide"><a class="button rect save" data-swap href={page.save}>Save to database</a><a class="button rect discard" data-swap
    href="{page.here}&confirm=discard">Discard</a></div>{/if}</article>

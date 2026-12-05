"use client";
import cytoscape, {type Core, type EdgeSingular, type LayoutOptions, type StylesheetStyle} from "cytoscape";
import {useEffect,useRef,useState} from "react";
import {Edge} from "./shared";
import styles from "./workspace.module.css";

type Item={id:string;name:string;type:string};
type Layout="cose"|"breadthfirst"|"circle";
const colors:Record<string,string>={
  Condition:"#1d6890",Anatomy:"#04776d",Finding:"#846033",Classification:"#7357a1",
  ClassificationCategory:"#956297",DiagnosticMethod:"#3f6993",Intervention:"#38734e",
  Drug:"#a35c43",ClinicalPrinciple:"#455a83",Skill:"#8e6550",SampleQuestion:"#627386",
};
const color=(type:string)=>colors[type]||"#53657d";
export const edgeKey=(edge:Edge)=>edge.id||edge.revision;
const graphStyles:StylesheetStyle[]=[
  {selector:"node",style:{"background-color":"data(color)",label:"data(name)",color:"#142d4e",width:34,height:34,
    "border-width":2,"border-color":"#ffffff","font-size":12,"font-weight":600,"min-zoomed-font-size":9,
    "text-wrap":"ellipsis","text-max-width":"145px","text-valign":"bottom","text-margin-y":7,
    "text-outline-width":2,"text-outline-color":"#f5f8fc"}},
  {selector:"edge",style:{width:2,"line-color":"#71869f","target-arrow-shape":"triangle","target-arrow-color":"#71869f",
    "arrow-scale":1.05,"curve-style":"bezier","control-point-step-size":48,"font-size":9,
    color:"#254969","text-background-color":"#ffffff","text-background-opacity":1,"text-background-padding":"3px"}},
  {selector:"edge.hover,edge.active,edge.labelled",style:{label:"data(type)"}},
  {selector:".muted",style:{opacity:.36}},
  {selector:"node.active",style:{"border-width":4,"border-color":"#0b7779","text-wrap":"wrap","text-max-width":"200px","min-zoomed-font-size":0}},
  {selector:"edge.active",style:{width:4,"line-color":"#0b7779","target-arrow-color":"#0b7779",opacity:1,"z-index":10}},
];

export function GraphCanvas({items,edges,selected,selectedEdge,fitKey,overview,onSelect,onEdge,onInspect}:{
  items:Item[];edges:Edge[];selected:string;selectedEdge?:string;fitKey:number;overview:boolean;
  onSelect:(id:string)=>void;onEdge:(edge:Edge)=>void;onInspect:()=>void;
}) {
  const host=useRef<HTMLDivElement>(null);
  const core=useRef<Core|null>(null);
  const actions=useRef({onSelect,onEdge,onInspect});
  const [layout,setLayout]=useState<Layout>("cose");
  const [category,setCategory]=useState("");
  const [edgeLabels,setEdgeLabels]=useState(false);
  const [hover,setHover]=useState("");
  const previousFit=useRef<number|null>(null);
  const types=[...new Set(items.map(n=>n.type))].sort();
  useEffect(()=>{actions.current={onSelect,onEdge,onInspect};},[onSelect,onEdge,onInspect]);
  useEffect(()=>{
    if(!host.current)return;
    const cy=cytoscape({container:host.current,style:graphStyles,minZoom:.015,maxZoom:3,boxSelectionEnabled:false,autounselectify:true});
    core.current=cy;
    function publish(){
      const el=cy.container();
      if(!el)return;
      el.dataset.graphCounts=JSON.stringify([cy.nodes().length,cy.edges().length]);
      el.dataset.graphZoom=String(cy.zoom());
      if(cy.nodes().length>180){
        delete el.dataset.graphNodes;
        delete el.dataset.graphEdges;
        return;
      }
      el.dataset.graphNodes=JSON.stringify(cy.nodes().map(n=>[n.id(),n.renderedPosition()]));
      el.dataset.graphEdges=JSON.stringify(cy.edges().map(e=>[e.data("key"),e.source().id(),e.data("type"),e.target().id(),(e as EdgeSingular).renderedMidpoint()]));
    }
    cy.on("tap","node",e=>actions.current.onSelect(e.target.id()));
    cy.on("tap","edge",e=>actions.current.onEdge(e.target.data("record")));
    cy.on("dbltap","node, edge",()=>actions.current.onInspect());
    cy.on("mouseover","node, edge",e=>{e.target.addClass("hover");setHover(e.target.isNode()?e.target.data("name"):e.target.data("type"));});
    cy.on("mouseout","node, edge",e=>{e.target.removeClass("hover");setHover("");});
    cy.on("layoutstop dragfree viewport",publish);
    let width=host.current.clientWidth;
    const resize=new ResizeObserver(([entry])=>{
      const next=entry.contentRect.width;
      cy.resize();
      if(next>0&&next<width*.72&&cy.nodes().length)cy.fit(undefined,32);
      if(next>0)width=next;
      publish();
    });
    resize.observe(host.current);
    return ()=>{resize.disconnect();cy.destroy();core.current=null;};
  },[]);
  function arrange(name:Layout) {
    const cy=core.current;
    if(!cy?.nodes().length)return;
    if(overview){
      const ranked=cy.nodes().sort((a,b)=>b.degree()-a.degree()||
        a.data("type").localeCompare(b.data("type"))||a.id().localeCompare(b.id()));
      let index=0;
      cy.batch(()=>{
        for(let ring=0;index<ranked.length;ring++){
          const radius=ring*76;
          const capacity=ring===0?1:Math.floor(2*Math.PI*radius/76);
          const count=Math.min(ranked.length-index,capacity);
          for(let slot=0;slot<count;slot++){
            const angle=2*Math.PI*slot/count+ring*.38;
            ranked[index++].position({x:Math.cos(angle)*radius,y:Math.sin(angle)*radius});
          }
        }
      });
      cy.fit(undefined,28);
      return;
    }
    const options={name,animate:false,fit:true,padding:45,randomize:name==="cose",nodeDimensionsIncludeLabels:true,
      componentSpacing:75,idealEdgeLength:()=>100,nodeRepulsion:()=>8000,spacingFactor:1.35,
      directed:true,roots:selected?cy.getElementById(selected):undefined} as LayoutOptions;
    if(cy.nodes().length===1){cy.center();return;}
    cy.layout(options).run();
  }
  useEffect(()=>{
    const cy=core.current;
    if(!cy)return;
    const known=new Set(items.map(n=>n.id));
    const desired=new Set(edges.map(e=>edgeKey(e)));
    const first=!cy.nodes().length;
    cy.batch(()=>{
      cy.edges().filter(e=>!desired.has(e.data("key"))).remove();
      cy.nodes().filter(n=>!known.has(n.id())).remove();
      const center=cy.getElementById(selected);
      const origin=center.nonempty()?center.position():{x:cy.width()/2,y:cy.height()/2};
      items.forEach((item,i)=>{
        const existing=cy.getElementById(item.id);
        const data={...item,color:color(item.type)};
        if(existing.nonempty())existing.data(data);
        else {
          const angle=i*2.39996;
          const distance=88+27*Math.sqrt(i);
          cy.add({group:"nodes",data,position:{x:origin.x+Math.cos(angle)*distance,y:origin.y+Math.sin(angle)*distance}});
        }
      });
      edges.forEach(record=>{
        const key=edgeKey(record),id="edge:"+key;
        let current=cy.getElementById(id);
        if(current.nonempty()&&(current.source().id()!==record.source||current.target().id()!==record.target)){
          current.remove();current=cy.getElementById(id);
        }
        const data={id,key,source:record.source,target:record.target,type:record.type,record};
        if(current.nonempty())current.data(data);
        else cy.add({group:"edges",data});
      });
    });
    if(items.length&&(first||previousFit.current!==fitKey)){
      arrange(layout);
      previousFit.current=fitKey;
    }
    cy.emit("viewport");
    // Layout choice is applied by the control. Refreshing selection never repositions existing nodes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[items,edges,fitKey,overview]);
  useEffect(()=>{
    const cy=core.current;
    if(!cy)return;
    const node=cy.getElementById(selected);
    const edge=selectedEdge?cy.getElementById("edge:"+selectedEdge):cy.collection();
    const connected=edge.nonempty()?edge.union(edge.connectedNodes()):node.union(node.neighborhood());
    cy.batch(()=>{
      cy.elements().removeClass("active muted");
      cy.edges().toggleClass("labelled",edgeLabels);
      if(connected.nonempty())cy.elements().difference(connected).addClass("muted");
      node.addClass("active");edge.addClass("active");
      if(category&&types.includes(category)){
        const matches=cy.nodes().filter(n=>n.data("type")===category);
        matches.union(matches.connectedEdges()).removeClass("muted");
        cy.elements().difference(matches.union(matches.connectedEdges())).addClass("muted");
      }
    });
  },[items,edges,selected,selectedEdge,edgeLabels,category,types]);
  function zoom(factor:number){
    const cy=core.current;
    if(cy)cy.zoom({level:cy.zoom()*factor,renderedPosition:{x:cy.width()/2,y:cy.height()/2}});
  }
  return <div className={styles.graphSurface}>
    <div className={styles.graphTools}>
      <button aria-label="Phóng to" onClick={()=>zoom(1.2)}>+</button>
      <button aria-label="Thu nhỏ" onClick={()=>zoom(1/1.2)}>−</button>
      <button onClick={()=>{const cy=core.current;if(cy?.nodes().length)cy.fit(undefined,45);}}>Vừa khung</button>
      {!overview&&<select aria-label="Bố cục đồ thị" value={layout} onChange={e=>{const name=e.target.value as Layout;setLayout(name);arrange(name);}}>
        <option value="cose">Lực hút – đẩy</option><option value="breadthfirst">Phân tầng</option><option value="circle">Vòng tròn</option>
      </select>}
      {!overview&&<button onClick={()=>arrange(layout)}>Sắp xếp lại</button>}
      <button aria-pressed={edgeLabels} onClick={()=>setEdgeLabels(!edgeLabels)}>Nhãn cạnh</button>
    </div>
    <div className={styles.graphStage}>
      <div ref={host} className={styles.interactiveGraph} aria-label="Đồ thị vùng lân cận"/>
      {hover&&<output className={styles.graphHover}>{hover}</output>}
      {!items.length&&<p className={styles.graphEmpty}>Tìm và chọn một node để xem vùng kết nối.</p>}
    </div>
    {!!types.length&&<ul className={styles.legend}>{types.map(type=><li key={type}>
      <button aria-pressed={category===type} onClick={()=>setCategory(category===type?"":type)}>
        <span style={{background:color(type)}}/>{type}
      </button>
    </li>)}</ul>}
  </div>;
}

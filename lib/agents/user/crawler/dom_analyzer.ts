import type { Page } from "playwright";
import type { InteractiveElement } from "../types";

/**
 * DOM을 순회해 키보드 접근성 검사 대상 요소를 선별하고 판정 신호를 추출한다.
 *
 * 선별·제외 기준은 협업사 규칙 문서("사용자 에이전트 규칙 정의: 키보드")를 따른다:
 *  - HTML 표준 대화형 콘텐츠(interactive content) 분류 → nativeKind
 *  - JS 이벤트 핸들러(인라인/프로퍼티 = 확정 신호, addEventListener = 보조 신호)
 *  - 제외: disabled / type=hidden / href 없는 a / inert / 미렌더링(display·visibility·rect 0)
 *
 * addEventListener 신호는 crawl 단계의 addInitScript 계측(__a11yL)에서 읽는다.
 * (tsx의 __name 주입을 피하기 위해 브라우저 코드는 문자열로 전달)
 */
export async function analyzeDOM(page: Page): Promise<InteractiveElement[]> {
  // 일부 레거시 사이트는 내장 프로토타입 오염으로 객체/배열 반환 직렬화가 깨진다
  // (evaluate가 undefined 반환) → JSON 문자열로 반환하고 Node에서 파싱한다.
  const raw = await page.evaluate(`(function(){
    var PROPS=["background-color","color","border-color","outline"];

    function getXPath(el){
      if(el.id)return'//*[@id="'+el.id+'"]';
      var parts=[],node=el;
      while(node&&node.nodeType===1&&node!==document.documentElement){
        var idx=1,sib=node.previousElementSibling;
        while(sib){if(sib.tagName===node.tagName)idx++;sib=sib.previousElementSibling;}
        parts.unshift(node.tagName.toLowerCase()+"["+idx+"]");
        node=node.parentElement;
      }
      return"/html/"+parts.join("/");
    }
    function getName(el){
      var a=el.getAttribute("aria-label");if(a)return a.trim();
      var lb=el.getAttribute("aria-labelledby");
      if(lb){var r=document.getElementById(lb);if(r&&r.textContent)return r.textContent.trim();}
      var t=el.getAttribute("title");if(t)return t.trim();
      return(el.textContent||"").trim().slice(0,50);
    }
    function hasHandler(el,type){
      return el.hasAttribute("on"+type)||typeof el["on"+type]==="function";
    }
    function anyHandler(el,types){
      for(var i=0;i<types.length;i++){if(hasHandler(el,types[i]))return true;}
      return false;
    }
    // addEventListener 계측(__a11yL) 조회 — 보조 신호
    function listeners(el){ return (el&&el.__a11yL)||{}; }
    function hasListener(el,types){
      var l=listeners(el);
      for(var i=0;i<types.length;i++){ if(l[types[i]]&&l[types[i]].length) return true; }
      return false;
    }
    // 자체 키 핸들러 소스(인라인+프로퍼티+리스너)
    function keySrcSelf(el){
      var s="",types=["keydown","keyup","keypress"];
      for(var i=0;i<types.length;i++){
        var fn=el["on"+types[i]];
        s+=(typeof fn==="function"?fn.toString():"")+" "+(el.getAttribute("on"+types[i])||"")+" ";
        var arr=listeners(el)[types[i]]||[];
        for(var j=0;j<arr.length;j++) s+=arr[j]+" ";
      }
      return s;
    }
    // 선조 요소 키 핸들러 소스 결합 (스펙: "요소 자체 또는 선조 요소")
    function keySrcAncestors(el){
      var s="",node=el.parentElement,depth=0;
      while(node&&node.nodeType===1&&depth<15){ s+=keySrcSelf(node)+" "; node=node.parentElement; depth++; }
      return s;
    }
    function srcHasEnterSpace(s){
      return /Enter|Space|['"] ['"]|keyCode\\s*=+\\s*13|keyCode\\s*=+\\s*32|which\\s*=+\\s*13|which\\s*=+\\s*32/.test(s);
    }
    function srcHasArrows(s){
      if(/ArrowUp|ArrowDown|ArrowLeft|ArrowRight/.test(s))return true;
      var v=/38/.test(s)&&/40/.test(s), h=/37/.test(s)&&/39/.test(s);
      return v||h;
    }
    function hoverDiffsFocus(el){
      try{
        var h=window.getComputedStyle(el,":hover"),f=window.getComputedStyle(el,":focus");
        for(var i=0;i<PROPS.length;i++){if(h.getPropertyValue(PROPS[i])!==f.getPropertyValue(PROPS[i]))return true;}
      }catch(e){return false;}
      return false;
    }
    // HTML 표준 대화형 콘텐츠 분류 (스펙 목록)
    function nativeKindOf(el,tag){
      if(tag==="a") return el.hasAttribute("href")?"a-href":null;
      if(tag==="area") return el.hasAttribute("href")?"area-href":null;
      if(tag==="audio") return el.hasAttribute("controls")?"audio-controls":null;
      if(tag==="button") return "button";
      if(tag==="details") return "details";
      if(tag==="summary") return (el.parentElement&&el.parentElement.tagName.toLowerCase()==="details")?"summary":null;
      if(tag==="embed") return "embed";
      if(tag==="iframe") return "iframe";
      if(tag==="img"){ if(el.hasAttribute("usemap"))return "img-usemap"; if(el.hasAttribute("controls"))return "img-controls"; return null; }
      if(tag==="input") return (el.getAttribute("type")||"").toLowerCase()!=="hidden"?"input":null;
      if(tag==="label") return "label";
      if(tag==="select") return "select";
      if(tag==="textarea") return "textarea";
      if(tag==="video") return el.hasAttribute("controls")?"video-controls":null;
      var ce=el.getAttribute("contenteditable");
      if(ce!==null&&ce!=="false") return "contenteditable";
      return null;
    }
    // 스펙 공통 제외 판정
    function exclusionOf(el,tag,style,rect){
      if(el.disabled===true) return "disabled 속성";
      if(tag==="input"&&(el.getAttribute("type")||"").toLowerCase()==="hidden") return "type=hidden";
      if(tag==="a"&&!el.hasAttribute("href")) return "href 없는 a";
      if(el.closest&&el.closest("[inert]")) return "inert 요소/자손";
      // area는 자체 박스가 없어(rect 0) 렌더링 제외 판정에서 예외 — 연결된 이미지가 렌더를 담당
      if(tag==="area") return "";
      if(style.display==="none") return "display:none";
      if(style.visibility==="hidden"||style.visibility==="collapse") return "visibility:"+style.visibility;
      if(rect.width===0||rect.height===0) return "렌더 크기 0";
      return "";
    }
    // 이미지맵 연결명: img[usemap] → usemap 값(#제거), area → 소속 map의 name
    function usemapNameOf(el,tag){
      if(tag==="img"&&el.hasAttribute("usemap")) return (el.getAttribute("usemap")||"").replace(/^#/,"");
      if(tag==="area"){ var m=el.closest&&el.closest("map"); return m?(m.getAttribute("name")||""):null; }
      return null;
    }

    var result=[];
    Array.from(document.querySelectorAll("*")).forEach(function(el,domIndex){
      var tag=el.tagName.toLowerCase();
      if(tag==="script"||tag==="style"||tag==="meta"||tag==="link"||tag==="head"||tag==="html"||tag==="body")return;
      var tabAttr=el.getAttribute("tabindex");
      var tabIndex=tabAttr!==null?parseInt(tabAttr,10):el.tabIndex;
      var kind=nativeKindOf(el,tag);

      var hasOnclick=hasHandler(el,"click");
      var hasOnkeydown=hasHandler(el,"keydown");
      var hasOnkeyup=hasHandler(el,"keyup");
      var hasOnkeypress=hasHandler(el,"keypress");
      var lClick=hasListener(el,["click","dblclick","mousedown","mouseup","pointerdown","pointerup"]);
      var lKey=hasListener(el,["keydown","keyup","keypress"]);

      // 마우스 이벤트 유형 (검사1) — 인라인/프로퍼티 + 리스너
      var hasMouseClick=hasOnclick||anyHandler(el,["dblclick","mousedown","mouseup","pointerdown","pointerup"])||lClick;
      var hasMouseHover=anyHandler(el,["mouseenter","mouseover"])||hasListener(el,["mouseenter","mouseover"]);
      var hasMouseScroll=anyHandler(el,["scroll","wheel"])||hasListener(el,["scroll","wheel"]);
      var hasMouseDrag=anyHandler(el,["dragstart","drag","dragend","dragover","drop","dragleave"])||hasListener(el,["dragstart","drag","drop"]);

      var anyKey=hasOnkeydown||hasOnkeyup||hasOnkeypress||lKey;
      var anyMouse=hasMouseClick||hasMouseHover||hasMouseScroll||hasMouseDrag;

      // 수집 대상: 네이티브 대화형 || 핸들러 보유 || tabindex 명시 || tabIndex>=0
      if(!kind&&!anyKey&&!anyMouse&&tabAttr===null&&tabIndex<0)return;

      var style=window.getComputedStyle(el);
      var rect=el.getBoundingClientRect();
      var exclusion=exclusionOf(el,tag,style,rect);

      var selfKeySrc=keySrcSelf(el);
      var ancKeySrc=keySrcAncestors(el);
      var combinedKeySrc=selfKeySrc+" "+ancKeySrc;
      var kd=(typeof el.onkeydown==="function"?el.onkeydown.toString():"")+" "+(el.getAttribute("onkeydown")||"");
      var role=el.getAttribute("role");

      result.push({
        index:domIndex,tag:tag,role:role||tag,
        name:getName(el),tabIndex:isNaN(tabIndex)?0:tabIndex,
        hasOnclick:hasOnclick,hasOnkeydown:hasOnkeydown,hasOnkeyup:hasOnkeyup,hasOnkeypress:hasOnkeypress,
        ariaExpanded:el.getAttribute("aria-expanded"),ariaChecked:el.getAttribute("aria-checked"),
        ariaDisabled:el.getAttribute("aria-disabled"),ariaModal:el.getAttribute("aria-modal"),
        isHidden:style.display==="none"||style.visibility==="hidden",
        isNativeInteractive:kind!==null&&kind!=="label",
        hoverStyleDiffersFromFocus:hoverDiffsFocus(el),
        hasEscapeHandler:kd.indexOf("Escape")>=0||kd.indexOf("27")>=0,
        hasTabInterceptHandler:(kd.indexOf("Tab")>=0||kd.indexOf("'9'")>=0||kd.indexOf("=== 9")>=0)&&(kd.indexOf("preventDefault")>=0||kd.indexOf("stopPropagation")>=0),
        hasMouseClick:hasMouseClick,hasMouseHover:hasMouseHover,hasMouseScroll:hasMouseScroll,hasMouseDrag:hasMouseDrag,
        hasKeyTimingDelay:selfKeySrc.indexOf("setTimeout")>=0||selfKeySrc.indexOf("setInterval")>=0,
        hasRoleAttr:role!==null,
        roleNonePresentation:role==="none"||role==="presentation",
        nativeKind:kind,
        excluded:exclusion!=="",exclusionReason:exclusion,
        isNestedContext:tag==="iframe"||tag==="embed",
        tabindexAttr:tabAttr,
        usemapName:usemapNameOf(el,tag),
        hasInlineKeyHandler:hasOnclick||hasOnkeydown||hasOnkeyup||hasOnkeypress,
        hasListenerKey:lKey,hasListenerClick:lClick,
        keyPreventsDefault:kind!==null&&anyKey&&(/preventDefault|return\\s+false/.test(selfKeySrc)),
        keyEnterSpaceSelfOrAncestor:anyKey||ancKeySrc.trim()!==""?srcHasEnterSpace(combinedKeySrc):false,
        keyArrowsSelfOrAncestor:anyKey||ancKeySrc.trim()!==""?srcHasArrows(combinedKeySrc):false,
        outerHTML:(el.outerHTML||"").slice(0,600),xpath:getXPath(el)
      });
    });
    return JSON.stringify(result);
  })()`) as string | undefined;
  return raw ? (JSON.parse(raw) as InteractiveElement[]) : [];
}

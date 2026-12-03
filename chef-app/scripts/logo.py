# Regenerates the logo files: python3 scripts/logo.py tava Tava tava public/brand
# Needs: pip install fonttools brotli uharfbuzz
import sys
WORD,LABEL,SLUG,OUT=sys.argv[1:5]
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
import io

SRC=__import__('os').path.join(__import__('os').path.dirname(__file__),'..','public','fonts','Fraunces-latin-full-normal.woff2')
font=TTFont(SRC)
inst=instantiateVariableFont(font,{'opsz':72,'wght':600,'SOFT':100,'WONK':0})
buf=io.BytesIO(); inst.flavor=None; inst.save(buf); data=buf.getvalue()
face=hb.Face(data); hbfont=hb.Font(face)
upm=inst['head'].unitsPerEm
gs=inst.getGlyphSet()

def text_path(text, size, x0, baseline):
    b=hb.Buffer(); b.add_str(text); b.guess_segment_properties()
    hb.shape(hbfont,b,{'kern':True,'liga':True})
    scale=size/upm; x=0; parts=[]
    order=inst.getGlyphOrder()
    for info,pos in zip(b.glyph_infos,b.glyph_positions):
        name=order[info.codepoint]
        pen=SVGPathPen(gs)
        tp=TransformPen(pen,(scale,0,0,-scale,x0+(x+pos.x_offset)*scale,baseline-pos.y_offset*scale))
        gs[name].draw(tp)
        d=pen.getCommands()
        if d: parts.append(d)
        x+=pos.x_advance
    return ' '.join(parts), x*scale

# Mark: a plate and a side plate. Big disc (your chef) with a smaller disc tucked at 2 o'clock
# (the backup), separated by a cut so it reads on any ground.
def mark(cx,cy,R, big, small, cut_id):
    r=R*0.40; sx=cx+R*0.78; sy=cy-R*0.78; gap=R*0.10
    return f'''<defs><mask id="{cut_id}" maskUnits="userSpaceOnUse"><rect x="{cx-R-2}" y="{sy-r-gap-2}" width="{2*R+r*2+gap*2+8}" height="{2*R+r*2+gap*2+8}" fill="#fff"/><circle cx="{sx:.2f}" cy="{sy:.2f}" r="{r+gap:.2f}" fill="#000"/></mask></defs>
<circle cx="{cx}" cy="{cy}" r="{R}" fill="{big}" mask="url(#{cut_id})"/><circle cx="{sx:.2f}" cy="{sy:.2f}" r="{r:.2f}" fill="{small}"/>'''

def lockup(word_fill, big, small, name):
    R=26; cx=R+2; cy=R+14; size=58
    d,w=text_path(WORD, size, cx+R+20, cy+size*0.30)
    W=int(cx+R+20+w+4); H=cy+R+4
    svg=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" role="img" aria-label="{LABEL}">{mark(cx,cy,R,big,small,"cut-"+name)}<path d="{d}" fill="{word_fill}"/></svg>'
    open(f'{OUT}/{name}.svg','w').write(svg); return W,H

print(lockup('#22201D','#D9482B','#3E2638',SLUG+'-logo'))
print(lockup('#FBF7F1','#E8603F','#F2B33D',SLUG+'-logo-reversed'))
R=40
open(f'{OUT}/{SLUG}-mark.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120" role="img" aria-label="{LABEL} mark">{mark(52,68,R,"#D9482B","#3E2638","cut-mark")}</svg>')
open(f'{OUT}/{SLUG}-app-icon.svg','w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024" role="img" aria-label="{LABEL} app icon"><rect width="1024" height="1024" rx="228" fill="#3E2638"/>{mark(452,572,300,"#E8603F","#F2B33D","cut-icon")}</svg>')

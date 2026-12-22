from app.services import marked as M

PAGE = """<html><head><title>x</title><script>var a = "<a href='/item/9'>nej</a>";</script></head><body>
<article><a href="https://www.dba.dk/recommerce/forsale/item/27797906"><h2>Nor48 vinduer, 975 &times; 585 mm</h2></a>
<div><a href="https://www.dba.dk/recommerce/forsale/item/27797906"><img alt="Product image"/></a></div>
<div><span>500&nbsp;kr.</span><div><span>Silkeborg</span><span>54 min.</span></div></div>
<button><span>Føj til favoritter</span></button><a href="https://www.dba.dk/recommerce/forsale/item/27797906">Gå til annoncen</a></article>
<a href="/map/recommerce/forsale?q=vinduer">Kort</a><style>.a{}</style></body></html>"""


def test_html_bliver_til_linjer_i_sidens_raekkefoelge_med_annoncens_adresse():
    lines = M.html_lines(PAGE).split("\n")
    assert lines == ["https://www.dba.dk/recommerce/forsale/item/27797906", "Nor48 vinduer, 975 × 585 mm", "500 kr.", "Silkeborg", "54 min.",
                     "Føj til favoritter", "Gå til annoncen", "Kort"]


def test_soegeord_renses_og_begraenses():
    assert M.clean_queries(["vinduer", "Vinduer", " køkken<script> ", "ab", None, "a", "b1", "c22", "d333", "e4444", "f55555", "g666666"]) == [
        "vinduer", "køkken script", "c22", "d333", "e4444", "f55555"]

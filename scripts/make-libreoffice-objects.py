"""Build a sample .ods with objects on a sheet, saved by LibreOffice itself, for the reader's tests.

    python3 scripts/make-libreoffice-objects.py [out.ods]

This writes a flat OpenDocument spreadsheet (.fods) by hand: a sheet of data with a column chart
anchored to D2, a text frame anchored to B7, a picture anchored to C8, and a rectangle with text
anchored to the page (in `table:shapes`). A headless LibreOffice opens it and saves it as .ods, so
the fixture holds LibreOffice's own frames: its chart object and replacement picture, its picture
part, its graphic styles and its units. The default output is
packages/core/test/serialization/fixtures/libreoffice-objects.ods.

    python3 scripts/make-libreoffice-objects.py --resave <in.ods> <out.ods>

opens any .ods (one Cellestra saved, say) in LibreOffice and saves it again, to see where
LibreOffice puts each object: unzip the result and read its content.xml.

It only runs LibreOffice's `soffice --convert-to`, with a throwaway profile each run.
"""

import os
import shutil
import subprocess
import sys
import tempfile

SOFFICE = "/Applications/LibreOffice.app/Contents/MacOS/soffice"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_OUT = os.path.join(ROOT, "packages/core/test/serialization/fixtures/libreoffice-objects.ods")

NS = " ".join(
    'xmlns:%s="%s"' % pair
    for pair in [
        ("office", "urn:oasis:names:tc:opendocument:xmlns:office:1.0"),
        ("style", "urn:oasis:names:tc:opendocument:xmlns:style:1.0"),
        ("text", "urn:oasis:names:tc:opendocument:xmlns:text:1.0"),
        ("table", "urn:oasis:names:tc:opendocument:xmlns:table:1.0"),
        ("draw", "urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"),
        ("fo", "urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"),
        ("xlink", "http://www.w3.org/1999/xlink"),
        ("svg", "urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"),
        ("chart", "urn:oasis:names:tc:opendocument:xmlns:chart:1.0"),
    ]
)

# A 1 × 1 px PNG.
PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

CHART = (
    '<draw:frame draw:name="Sales chart" svg:x="0.2cm" svg:y="0.1cm" svg:width="8cm" svg:height="5cm" draw:z-index="1">'
    '<draw:object><office:document office:mimetype="application/vnd.oasis.opendocument.chart" office:version="1.3">'
    '<office:body><office:chart><chart:chart chart:class="chart:bar" svg:width="8cm" svg:height="5cm">'
    "<chart:title><text:p>Sales</text:p></chart:title>"
    '<chart:plot-area table:cell-range-address="Data.A1:Data.B4" chart:data-source-has-labels="both">'
    '<chart:axis chart:dimension="x" chart:name="primary-x"><chart:categories table:cell-range-address="Data.A2:Data.A4"/></chart:axis>'
    '<chart:axis chart:dimension="y" chart:name="primary-y"/>'
    '<chart:series chart:values-cell-range-address="Data.B2:Data.B4" chart:label-cell-address="Data.B1" chart:class="chart:bar"/>'
    "</chart:plot-area></chart:chart></office:chart></office:body></office:document></draw:object></draw:frame>"
)

NOTE = (
    '<draw:frame draw:name="Note" svg:x="0.5cm" svg:y="0.25cm" svg:width="4cm" svg:height="2cm" draw:z-index="2">'
    "<draw:text-box><text:p>Hello world</text:p></draw:text-box></draw:frame>"
)

LOGO = (
    '<draw:frame draw:name="Logo" svg:x="0cm" svg:y="0cm" svg:width="1cm" svg:height="1cm" draw:z-index="3">'
    "<draw:image><office:binary-data>%s</office:binary-data></draw:image></draw:frame>" % PIXEL
)

BOX = (
    '<table:shapes><draw:custom-shape draw:name="Box" svg:x="12cm" svg:y="1cm" svg:width="3cm" svg:height="1.5cm" draw:z-index="0">'
    "<text:p>Boxed</text:p>"
    '<draw:enhanced-geometry svg:viewBox="0 0 21600 21600" draw:type="rectangle" '
    'draw:enhanced-path="M 0 0 L 21600 0 21600 21600 0 21600 0 0 Z N"/></draw:custom-shape></table:shapes>'
)


def text(s):
    return '<table:table-cell office:value-type="string"><text:p>%s</text:p></table:table-cell>' % s


def number(v):
    return '<table:table-cell office:value-type="float" office:value="%s"><text:p>%s</text:p></table:table-cell>' % (v, v)


def holding(content):
    return "<table:table-cell>%s</table:table-cell>" % content


def row(*cells):
    return "<table:table-row>%s</table:table-row>" % "".join(cells)


BLANK = "<table:table-cell/>"


def flat_document():
    rows = [
        row(text("Region"), text("Sales")),
        row(text("North"), number(10), BLANK, holding(CHART)),
        row(text("South"), number(25)),
        row(text("West"), number(17)),
        row(BLANK),
        row(BLANK),
        row(BLANK, holding(NOTE)),
        row(BLANK, BLANK, holding(LOGO)),
    ]
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<office:document %s office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.spreadsheet">'
        '<office:body><office:spreadsheet><table:table table:name="Data">%s'
        '<table:table-column table:number-columns-repeated="4"/>%s</table:table>'
        "</office:spreadsheet></office:body></office:document>\n"
    ) % (NS, BOX, "".join(rows))


def soffice(profile, *args):
    subprocess.run(
        [SOFFICE, "--headless", "--nologo", "--norestore", "-env:UserInstallation=file://" + profile, *args],
        check=True,
        timeout=300,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


def convert(source, out):
    """Open `source` in LibreOffice, save it as .ods at `out`."""
    work = tempfile.mkdtemp(prefix="cellestra-lo-")
    try:
        name = os.path.splitext(os.path.basename(source))[0]
        outdir = os.path.join(work, "out")
        soffice(os.path.join(work, "profile"), "--convert-to", "ods", "--outdir", outdir, source)
        made = os.path.join(outdir, name + ".ods")
        if not os.path.exists(made):
            sys.exit("LibreOffice wrote no .ods")
        os.makedirs(os.path.dirname(out), exist_ok=True)
        shutil.copy(made, out)
        print("wrote", out)
    finally:
        shutil.rmtree(work, ignore_errors=True)


def make(out):
    work = tempfile.mkdtemp(prefix="cellestra-lo-")
    try:
        source = os.path.join(work, "libreoffice-objects.fods")
        with open(source, "w", encoding="utf-8") as f:
            f.write(flat_document())
        convert(source, out)
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:1] == ["--resave"]:
        convert(os.path.abspath(args[1]), os.path.abspath(args[2]))
    else:
        make(os.path.abspath(args[0] if args else DEFAULT_OUT))

import fitz # type: ignore
import os

def extract_text_from_pdf(pdf_path: str):
    doc = fitz.open(pdf_path)

    pages = []

    for page_number in range(len(doc)):
        page = doc.load_page(page_number)

        text = page.get_text()

        pages.append({
            "page": page_number + 1,
            "text": text
        })

    return pages


def extract_image_blocks_from_pdf(pdf_path: str, filename: str):
    doc = fitz.open(pdf_path)

    image_blocks = []

    image_dir = os.path.join("uploads", "images")
    os.makedirs(image_dir, exist_ok=True)

    for page_index in range(len(doc)):
        page = doc.load_page(page_index)
        page_number = page_index + 1

        images = page.get_images(full=True)

        for image_index, img in enumerate(images):
            xref = img[0]

            rects = page.get_image_rects(xref)

            for rect_index, rect in enumerate(rects):
                
                nearby_text = page.get_text()

                pix = fitz.Pixmap(doc, xref)

                image_filename = f"{filename}_p{page_number}_img{image_index}_{rect_index}.png"
                image_filename = image_filename.replace("/", "_")

                image_path = os.path.join(image_dir, image_filename)

                if pix.n - pix.alpha < 4:
                    pix.save(image_path)
                else:
                    pix = fitz.Pixmap(fitz.csRGB, pix)
                    pix.save(image_path)

                image_blocks.append({
                    "filename": filename,
                    "page": page_number,
                    "x0": rect.x0,
                    "y0": rect.y0,
                    "x1": rect.x1,
                    "y1": rect.y1,
                    "nearby_text": nearby_text[:2000],
                    "caption": None,
                    "image_path": image_path
                })

    return image_blocks

def render_pdf_pages_to_images(pdf_path: str, filename: str, pages_text: list):

    doc = fitz.open(pdf_path)

    page_visuals = []

    image_dir = os.path.join("uploads", "page_images")

    os.makedirs(image_dir, exist_ok=True)

    safe_filename = filename.replace("/", "_").replace(".pdf", "")

    for page_index in range(len(doc)):

        page = doc.load_page(page_index)

        page_number = page_index + 1

        # 해상도 조절: 2배 확대 렌더링

        matrix = fitz.Matrix(2, 2)

        pix = page.get_pixmap(matrix=matrix)

        image_filename = f"{safe_filename}_p{page_number}.png"

        image_path = os.path.join(image_dir, image_filename)

        pix.save(image_path)

        nearby_text = ""

        if page_index < len(pages_text):

            nearby_text = pages_text[page_index].get("text", "")[:3000]

        page_visuals.append({

            "filename": filename,

            "page": page_number,

            "image_path": image_path,

            "nearby_text": nearby_text

        })

    return page_visuals
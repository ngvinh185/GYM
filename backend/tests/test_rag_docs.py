from student_assitant.pdf.pdf_handle import FAQ_PATH, get_docs


def test_faq_entries_load_as_whole_chunks():
    docs = get_docs()
    faq = [d for d in docs if d.metadata["source"] == FAQ_PATH.name]
    sections = [s for s in FAQ_PATH.read_text(encoding="utf-8").split("\n---\n") if s.strip()]
    # mỗi mục hỏi đáp là 1 chunk: bị cắt đôi thì phần trả lời mất câu hỏi đi kèm
    assert len(faq) == len(sections) > 0
    assert any(d.metadata["source"] == "thong_tin_phong_gym.txt" for d in docs)


def test_every_course_in_info_file_is_in_faq_price_list():
    docs = get_docs()
    names = [
        line.split(":", 1)[1].strip()
        for d in docs
        for line in d.page_content.splitlines()
        if line.startswith("Khóa học tại GYM VRS:")
    ]
    price_list = next(d.page_content for d in docs if "NGÂN SÁCH THẤP" in d.page_content)
    assert len(names) == 6
    for name in names:
        assert name in price_list, name

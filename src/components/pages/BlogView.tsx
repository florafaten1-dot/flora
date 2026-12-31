import React from 'react';
import { ArrowRight, CalendarDays, Flower2, Tag } from 'lucide-react';
import { BLOG_POSTS, getBlogPost, type BlogPost } from '../../lib/blogPosts';

const formatDate = (iso: string) => {
  try {
    return new Intl.DateTimeFormat('ar-SA-u-ca-gregory', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }).format(new Date(`${iso}T00:00:00`));
  } catch {
    return iso;
  }
};

const ProductLinks: React.FC<{ post: BlogPost }> = ({ post }) => (
  <div className="bg-[#FFF0F4] border border-[#F8DDE6] rounded-3xl p-5 sm:p-6 space-y-3">
    <h2 className="text-base font-bold text-[#AD647D] flex items-center gap-2">
      <Tag className="w-4 h-4 text-[#C9A46A]" />
      اطلبي من المتجر مباشرة
    </h2>
    <ul className="space-y-2">
      {post.productLinks.map((link) => (
        <li key={link.url + link.label}>
          <a
            href={link.url}
            className="flex items-center justify-between gap-3 bg-white border border-[#F8DDE6] rounded-2xl px-4 py-3 text-sm font-bold text-[#4A2030] hover:border-[#AD647D] transition"
          >
            <span>{link.label}</span>
            <span className="text-[#AD647D] whitespace-nowrap">{link.price} ر.س</span>
          </a>
        </li>
      ))}
    </ul>
    <p className="text-xs text-[#5D2B3D]/80 leading-relaxed">
      خصم 10% بكود <strong>F10</strong> في السلة، توصيل داخل مكة المكرمة خلال 2–5 أيام
      (20 ريالًا ومجاني من 120 ريالًا)، والدفع عند الاستلام.
    </p>
  </div>
);

export const BlogListView: React.FC = () => (
  <div className="w-full max-w-4xl mx-auto px-4 py-6 sm:py-8 animate-fadeIn space-y-8">
    <div className="text-center space-y-3">
      <div className="w-16 h-16 rounded-full bg-gradient-to-tr from-[#E7A0B4] to-[#F8DDE6] border-2 border-[#C9A46A] flex items-center justify-center mx-auto shadow-md">
        <Flower2 className="w-8 h-8 text-[#AD647D]" />
      </div>
      <h1 className="text-3xl sm:text-4xl font-black text-[#2D141E] font-serif-lux">
        مدونة فلورا فاتن
      </h1>
      <p className="text-sm text-[#5D2B3D]/80 max-w-xl mx-auto leading-relaxed">
        مقالات عن ورد الساتان الدائم والباقات والبكجات والتوزيعات في مكة المكرمة،
        بأسعارها وروابط طلبها المباشرة.
      </p>
    </div>

    <div className="grid gap-5 sm:grid-cols-2">
      {BLOG_POSTS.map((post) => (
        <article
          key={post.slug}
          className="bg-white rounded-3xl border border-[#F8DDE6] overflow-hidden shadow-xs flex flex-col"
        >
          <a href={`/blog/${post.slug}`} className="block">
            <img
              src={post.image}
              alt={post.imageAlt}
              loading="lazy"
              className="w-full h-52 object-cover"
            />
          </a>
          <div className="p-5 space-y-3 flex flex-col flex-1">
            <span className="text-[11px] text-[#C9A46A] font-bold flex items-center gap-1">
              <CalendarDays className="w-3.5 h-3.5" />
              {formatDate(post.date)}
            </span>
            <h2 className="text-lg font-black text-[#2D141E] leading-snug">
              <a href={`/blog/${post.slug}`} className="hover:text-[#AD647D] transition">
                {post.title}
              </a>
            </h2>
            <p className="text-sm text-[#5D2B3D]/80 leading-relaxed flex-1">{post.description}</p>
            <a
              href={`/blog/${post.slug}`}
              className="text-sm font-bold text-[#AD647D] hover:text-[#8C465F] transition"
            >
              اقرئي المقالة ←
            </a>
          </div>
        </article>
      ))}
    </div>
  </div>
);

export const BlogPostView: React.FC<{ slug: string }> = ({ slug }) => {
  const post = getBlogPost(slug);

  if (!post) {
    return (
      <div className="w-full max-w-3xl mx-auto px-4 py-10 animate-fadeIn text-center space-y-4">
        <h1 className="text-2xl font-black text-[#2D141E]">المقالة غير موجودة</h1>
        <p className="text-sm text-[#5D2B3D]/80">
          ربما تغيّر رابطها. تصفحي مقالات المدونة أو عودي إلى المتجر.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <a
            href="/blog"
            className="py-2.5 px-5 bg-[#AD647D] hover:bg-[#8C465F] text-white rounded-xl text-sm font-bold transition"
          >
            كل المقالات
          </a>
          <a
            href="/"
            className="py-2.5 px-5 bg-white border border-[#F8DDE6] text-[#4A2030] rounded-xl text-sm font-bold transition"
          >
            العودة للمتجر
          </a>
        </div>
      </div>
    );
  }

  const others = BLOG_POSTS.filter((p) => p.slug !== post.slug).slice(0, 2);

  return (
    <article className="w-full max-w-3xl mx-auto px-4 py-6 sm:py-8 animate-fadeIn space-y-6">
      <a
        href="/blog"
        className="inline-flex items-center gap-1 text-sm font-bold text-[#AD647D] hover:text-[#8C465F] transition"
      >
        <ArrowRight className="w-4 h-4" />
        مدونة فلورا فاتن
      </a>

      <header className="space-y-3">
        <span className="text-[11px] text-[#C9A46A] font-bold flex items-center gap-1">
          <CalendarDays className="w-3.5 h-3.5" />
          {formatDate(post.date)}
        </span>
        <h1 className="text-2xl sm:text-4xl font-black text-[#2D141E] font-serif-lux leading-snug">
          {post.title}
        </h1>
        <p className="text-base text-[#5D2B3D]/90 leading-relaxed">{post.intro}</p>
      </header>

      <img
        src={post.image}
        alt={post.imageAlt}
        className="w-full max-h-[28rem] object-cover rounded-3xl border border-[#F8DDE6]"
      />

      {post.sections.map((section) => (
        <section key={section.heading} className="space-y-3">
          <h2 className="text-xl font-bold font-serif-lux text-[#AD647D]">{section.heading}</h2>
          {section.paragraphs.map((paragraph, i) => (
            <p key={i} className="text-sm sm:text-base text-[#4A2030] leading-loose">
              {paragraph}
            </p>
          ))}
        </section>
      ))}

      <ProductLinks post={post} />

      {others.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold font-serif-lux text-[#2D141E]">مقالات أخرى</h2>
          <ul className="space-y-2">
            {others.map((other) => (
              <li key={other.slug}>
                <a
                  href={`/blog/${other.slug}`}
                  className="block bg-white border border-[#F8DDE6] rounded-2xl px-4 py-3 text-sm font-bold text-[#4A2030] hover:border-[#AD647D] transition"
                >
                  {other.title}
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
};

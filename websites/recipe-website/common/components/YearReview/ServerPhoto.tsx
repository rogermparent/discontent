import { RecipeCardPlaceholder } from "../List/shared";
import { RecipeImage } from "../RecipeImage";
import { YEAR_PHOTO, type YearPhoto } from ".";

export const ServerPhoto: YearPhoto = ({ recipe: { slug, name, image } }) => {
  const placeholder = <RecipeCardPlaceholder name={name} />;
  return image ? (
    <RecipeImage
      slug={slug}
      image={image}
      {...YEAR_PHOTO}
      fallback={placeholder}
    />
  ) : (
    placeholder
  );
};

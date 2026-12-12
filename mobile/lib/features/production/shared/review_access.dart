import '../../../core/api/api_client.dart';
import '../../../core/api/endpoints.dart';

/// What GET /oee-review/access says about the logged-in user (web
/// hooks/useReviewAccess.jsx). `isAdmin`: Admin / Super Admin — may change a
/// process's Operator Planned Shift and is never locked out of an entry.
/// `canReview`: may review OEE entries — an admin, or a process's OEE review
/// approver picked in Process Master (approvers get nothing else). The server
/// enforces the same rules on every request; this only decides what the
/// screens offer.
class ReviewAccess {
  const ReviewAccess({required this.canReview, required this.isAdmin, this.processNames = const []});
  final bool canReview;
  final bool isAdmin;
  /// The processes an approver was picked for (empty for an admin).
  final List<String> processNames;
  static const none = ReviewAccess(canReview: false, isAdmin: false);
}

class ReviewAccessRepository {
  const ReviewAccessRepository();

  /// [ReviewAccess.none] when the lookup fails (offer nothing).
  Future<ReviewAccess> access() async {
    try {
      final data = asMap(await Api.get(Endpoints.oeeReviewAccess));
      final processes = data['processes'];
      return ReviewAccess(
        canReview: data['canReview'] == true,
        isAdmin: data['isAdmin'] == true,
        processNames: [
          if (processes is List)
            for (final p in processes)
              if (p is Map) '${p['processName'] ?? ''}',
        ],
      );
    } catch (_) {
      return ReviewAccess.none;
    }
  }

  /// Admin / Super Admin (Full access).
  Future<bool> isFullAccess() async => (await access()).isAdmin;

  /// May review OEE entries (an admin or an approver).
  Future<bool> canReview() async => (await access()).canReview;
}
